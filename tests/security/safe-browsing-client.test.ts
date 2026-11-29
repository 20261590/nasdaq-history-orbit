import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseHashSearchResponse, searchHashes } from '../../src/features/security/safe-browsing/client'
import { SafeBrowsingError } from '../../src/features/security/safe-browsing/types'

const fullHash = btoa('A'.repeat(32))
const prefix = btoa('A'.repeat(4))
const secondPrefix = btoa('B'.repeat(4))
const signal = new AbortController().signal

const concat = (...parts: readonly Uint8Array[]) => {
  const result = new Uint8Array(parts.reduce((length, part) => length + part.length, 0))
  let offset = 0
  for (const part of parts) { result.set(part, offset); offset += part.length }
  return result
}
const varint = (input: number | bigint) => {
  let value = BigInt(input)
  const bytes: number[] = []
  do {
    const next = Number(value & 0x7fn)
    value >>= 7n
    bytes.push(value === 0n ? next : next | 0x80)
  } while (value !== 0n)
  return new Uint8Array(bytes)
}
const bytesField = (field: number, value: Uint8Array) =>
  concat(varint((field << 3) | 2), varint(value.length), value)
const enumField = (field: number, value: number) => concat(varint(field << 3), varint(value))
const binaryResponse = (hashes: readonly Uint8Array[] = [], seconds = 60, nanos = 0) => concat(
  ...hashes.map(hash => bytesField(1, hash)),
  bytesField(2, concat(enumField(1, seconds), enumField(2, nanos))),
)
const binaryFullHash = (hash: Uint8Array, details: readonly Uint8Array[] = []) => concat(
  bytesField(1, hash), ...details.map(detail => bytesField(2, detail)),
)
const protobuf = (body: Uint8Array) => new Response(Uint8Array.from(body).buffer, {
  headers: { 'Content-Type': 'application/x-protobuf' },
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
describe('hash search transport', () => {
  it('sends only base64 prefixes to v5 without the unsupported alt parameter', async () => {
    const transport = vi.fn(async (request: Request) => {
      const url = new URL(request.url)
      expect(url.origin + url.pathname).toBe('https://safebrowsing.googleapis.com/v5/hashes:search')
      expect(url.searchParams.has('alt')).toBe(false)
      expect(url.searchParams.getAll('hashPrefixes')).toEqual([prefix, secondPrefix])
      expect(request.headers.get('X-Goog-Api-Key')).toBe('private-key')
      expect(request.method).toBe('GET')
      expect(request.credentials).toBe('omit')
      expect(request.referrerPolicy).toBe('strict-origin-when-cross-origin')
      expect(request.redirect).toBe('error')
      expect(request.headers.get('Accept')).toBe('application/x-protobuf')
      expect(request.url).not.toContain('private-key')
      return Response.json({ cacheDuration: '3.123456789s', fullHashes: [] })
    })
    vi.stubGlobal('fetch', transport)

    const reply = await searchHashes([prefix, secondPrefix, prefix], 'private-key', signal)

    expect(reply).toEqual({ matches: [], cacheDurationMs: 3123.456789 })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('decodes the actual protobuf response, exact hashes, multiple threats, and duration', async () => {
    const hash = new Uint8Array(32).fill(65)
    const details = [
      enumField(1, 1),
      enumField(1, 2),
      concat(enumField(1, 3), bytesField(2, varint(1))),
      enumField(1, 99),
    ]
    vi.stubGlobal('fetch', vi.fn(async () => protobuf(binaryResponse([
      binaryFullHash(hash, details),
    ], 3, 123_000_000))))

    await expect(searchHashes([prefix], 'private-key', signal)).resolves.toEqual({
      cacheDurationMs: 3123,
      matches: [{ fullHash, threats: ['MALWARE', 'SOCIAL_ENGINEERING'] }],
    })
  })

  it('accepts an empty protobuf full-hash list as a checked negative result', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => protobuf(binaryResponse([], 120))))
    await expect(searchHashes([prefix], 'private-key', signal)).resolves.toEqual({
      cacheDurationMs: 120_000, matches: [],
    })
  })

  it('discards unknown or non-enforceable details while retaining supported threats', () => {
    const reply = parseHashSearchResponse({
      cacheDuration: '60s',
      futureField: 'ignored',
      fullHashes: [{ fullHash, futureField: 42, fullHashDetails: [
        { threatType: 'MALWARE', attributes: [] },
        { threatType: 'SOCIAL_ENGINEERING', attributes: ['NEW_ATTRIBUTE'] },
        { threatType: 'FUTURE_THREAT', attributes: [] },
        { threatType: 'UNWANTED_SOFTWARE', attributes: ['CANARY'] },
        { threatType: 'POTENTIALLY_HARMFUL_APPLICATION', attributes: ['FRAME_ONLY'] },
        { threatType: 'MALWARE', attributes: ['THREAT_ATTRIBUTE_UNSPECIFIED'] },
      ] }],
    })
    expect(reply).toEqual({
      cacheDurationMs: 60_000,
      matches: [{ fullHash, threats: ['MALWARE'] }],
    })
  })

  it('accepts omitted protobuf repeated fields as empty evidence', () => {
    expect(parseHashSearchResponse({
      cacheDuration: '0s', fullHashes: [{ fullHash }],
    })).toEqual({ cacheDurationMs: 0, matches: [] })
  })

  it.each([
    { cacheDuration: undefined, fullHashes: [] },
    { cacheDuration: '1.1234567890s', fullHashes: [] },
    { cacheDuration: '-1s', fullHashes: [] },
    { cacheDuration: '1s', fullHashes: [{ fullHash: prefix, fullHashDetails: [] }] },
    { cacheDuration: '1s', fullHashes: [{ fullHash, fullHashDetails: 'invalid' }] },
    { cacheDuration: '1s', fullHashes: {} },
  ])('rejects malformed response data without trusting an empty result', payload => {
    expect(() => parseHashSearchResponse(payload)).toThrow(new SafeBrowsingError('INVALID_RESPONSE'))
  })

  it.each([
    [400, 'BAD_REQUEST'], [401, 'UNAUTHENTICATED'], [403, 'FORBIDDEN'],
    [429, 'RATE_LIMITED'], [503, 'SERVER_ERROR'],
  ] as const)('classifies HTTP %i without leaking the server body', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response('https://private.example/path?secret=1 private-key', { status })))
    const error = await searchHashes([prefix], 'private-key', signal)
      .then(() => undefined, cause => cause)
    expect(error).toBeInstanceOf(SafeBrowsingError)
    expect(error).toMatchObject({ code, httpStatus: status })
    expect(JSON.stringify(error)).not.toContain('private-key')
    expect(String(error)).not.toContain('private.example')
  })

  it('converts malformed JSON, protobuf, content types, and network failures into bounded codes', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('not json', {
      headers: { 'Content-Type': 'application/json' },
    })))
    await expect(searchHashes([prefix], 'private-key', signal)).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' })
    vi.stubGlobal('fetch', vi.fn(async () => protobuf(new Uint8Array([0xff]))))
    await expect(searchHashes([prefix], 'private-key', signal)).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' })
    vi.stubGlobal('fetch', vi.fn(async () => new Response('ok', {
      headers: { 'Content-Type': 'text/plain' },
    })))
    await expect(searchHashes([prefix], 'private-key', signal)).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' })
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('private-key https://private.example') }))
    const error = await searchHashes([prefix], 'private-key', signal)
      .then(() => undefined, cause => cause)
    expect(error).toMatchObject({ code: 'NETWORK' })
    expect(String(error)).not.toContain('private-key')
  })

  it('rejects invalid protobuf hash lengths and cache durations', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => protobuf(binaryResponse([
      binaryFullHash(new Uint8Array(4), [enumField(1, 1)]),
    ]))))
    await expect(searchHashes([prefix], 'private-key', signal)).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' })

    vi.stubGlobal('fetch', vi.fn(async () => protobuf(binaryResponse([], 1, 1_000_000_000))))
    await expect(searchHashes([prefix], 'private-key', signal)).rejects
      .toMatchObject({ code: 'INVALID_RESPONSE' })
  })

  it('does not dispatch when key or prefix is invalid', async () => {
    const transport = vi.fn()
    vi.stubGlobal('fetch', transport)
    await expect(searchHashes([prefix], ' ', signal)).rejects.toMatchObject({ code: 'KEY_REQUIRED' })
    await expect(searchHashes(['invalid'], 'private-key', signal))
      .rejects.toMatchObject({ code: 'INVALID_RESPONSE' })
    expect(transport).not.toHaveBeenCalled()
  })

  it('does not retry the configured 10 second timeout', async () => {
    vi.useFakeTimers()
    let started: () => void = () => { throw new Error('uninitialized') }
    const requestStarted = new Promise<void>(resolve => { started = resolve })
    const transport = vi.fn(async (request: Request) => {
      started()
      return new Promise<Response>((_, reject) => request.signal.addEventListener(
        'abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
    })
    vi.stubGlobal('fetch', transport)
    const run = searchHashes([prefix], 'private-key', signal)
    const result = run.then(() => undefined, cause => cause)
    await requestStarted
    await vi.advanceTimersByTimeAsync(10_001)
    expect(await result).toMatchObject({ code: 'TIMEOUT' })
    expect(transport).toHaveBeenCalledTimes(1)
  })

  it('distinguishes an explicit user cancellation from a network failure', async () => {
    const controller = new AbortController()
    let started: () => void = () => { throw new Error('uninitialized') }
    const requestStarted = new Promise<void>(resolve => { started = resolve })
    vi.stubGlobal('fetch', vi.fn(async (request: Request) => {
      started()
      return new Promise<Response>((_, reject) => request.signal.addEventListener(
        'abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true }))
    }))
    const run = searchHashes([prefix], 'private-key', controller.signal)
    await requestStarted
    controller.abort()
    await expect(run).rejects.toMatchObject({ code: 'CANCELLED' })
  })
})
