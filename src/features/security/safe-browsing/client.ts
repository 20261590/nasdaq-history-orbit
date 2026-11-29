import ky, { TimeoutError } from 'ky'
import { z } from 'zod'
import { decodeHashSearchResponse } from './protobuf'
import { SafeBrowsingError, threatTypes } from './types'
import type { HashSearchReply, ThreatType } from './types'

const responseSchema = z.object({
  cacheDuration: z.string(),
  fullHashes: z.array(z.object({
    fullHash: z.string(),
    fullHashDetails: z.array(z.object({
      threatType: z.unknown(),
      attributes: z.array(z.unknown()).optional(),
    })).optional(),
  })).optional(),
})

const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/

function normalizedHash(value: string, bytes: number): string | null {
  if (!base64Pattern.test(value)) return null
  try {
    const decoded = atob(value)
    return decoded.length === bytes ? btoa(decoded) : null
  } catch {
    return null
  }
}

export function parseHashSearchResponse(input: unknown): HashSearchReply {
  const parsed = responseSchema.safeParse(input)
  if (!parsed.success) throw new SafeBrowsingError('INVALID_RESPONSE')

  const duration = /^(\d+)(?:\.(\d{1,9}))?s$/.exec(parsed.data.cacheDuration)
  const cacheDurationMs = duration === null ? NaN
    : Number(duration[1]) * 1000 + Number(`0.${duration[2] ?? '0'}`) * 1000
  if (!Number.isFinite(cacheDurationMs) || cacheDurationMs < 0
    || cacheDurationMs > Number.MAX_SAFE_INTEGER) {
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }

  const matches = new Map<string, Set<ThreatType>>()
  for (const hash of parsed.data.fullHashes ?? []) {
    const fullHash = normalizedHash(hash.fullHash, 32)
    if (fullHash === null) throw new SafeBrowsingError('INVALID_RESPONSE')
    const threats = matches.get(fullHash) ?? new Set<ThreatType>()
    for (const detail of hash.fullHashDetails ?? []) {
      const threat = threatTypes.find(type => type === detail.threatType)
      if (threat === undefined || (detail.attributes ?? []).some(attribute =>
          attribute !== 'CANARY' && attribute !== 'FRAME_ONLY')) continue
      if (detail.attributes?.includes('CANARY') || detail.attributes?.includes('FRAME_ONLY')) continue
      threats.add(threat)
    }
    matches.set(fullHash, threats)
  }
  return {
    matches: [...matches].filter(([, threats]) => threats.size > 0)
      .map(([fullHash, threats]) => ({ fullHash, threats: [...threats] })),
    cacheDurationMs,
  }
}

export async function searchHashes(
  prefixes: readonly string[], apiKey: string, signal: AbortSignal,
): Promise<HashSearchReply> {
  if (!apiKey.trim()) throw new SafeBrowsingError('KEY_REQUIRED')
  const unique = [...new Set(prefixes)]
  if (unique.length === 0 || unique.length > 1000
    || unique.some(prefix => normalizedHash(prefix, 4) === null)) {
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }
  const params = new URLSearchParams()
  for (const prefix of unique) params.append('hashPrefixes', prefix)
  try {
    const response = await ky.get('https://safebrowsing.googleapis.com/v5/hashes:search', {
      searchParams: params,
      headers: { 'X-Goog-Api-Key': apiKey, Accept: 'application/x-protobuf' },
      retry: 0,
      throwHttpErrors: false,
      timeout: 10_000,
      signal,
      credentials: 'omit',
      referrerPolicy: 'strict-origin-when-cross-origin',
      redirect: 'error',
    })
    if (!response.ok) {
      if (response.status === 400) throw new SafeBrowsingError('BAD_REQUEST', response.status)
      if (response.status === 401) throw new SafeBrowsingError('UNAUTHENTICATED', response.status)
      if (response.status === 403) throw new SafeBrowsingError('FORBIDDEN', response.status)
      if (response.status === 429) throw new SafeBrowsingError('RATE_LIMITED', response.status)
      if (response.status >= 500) throw new SafeBrowsingError('SERVER_ERROR', response.status)
      throw new SafeBrowsingError('NETWORK', response.status)
    }
    const contentType = response.headers.get('Content-Type')?.split(';', 1)[0]?.trim().toLowerCase()
    if (contentType === 'application/x-protobuf') {
      return decodeHashSearchResponse(new Uint8Array(await response.arrayBuffer()))
    }
    if (contentType === 'application/json') {
      try { return parseHashSearchResponse(await response.json()) }
      catch (error) {
        if (error instanceof SafeBrowsingError) throw error
        throw new SafeBrowsingError('INVALID_RESPONSE')
      }
    }
    throw new SafeBrowsingError('INVALID_RESPONSE')
  } catch (error) {
    if (error instanceof SafeBrowsingError) throw error
    if (error instanceof TimeoutError) throw new SafeBrowsingError('TIMEOUT')
    throw new SafeBrowsingError(signal.aborted ? 'CANCELLED' : 'NETWORK')
  }
}
