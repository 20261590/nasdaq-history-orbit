import { SafeBrowsingError } from './types'
import type { HashSearchReply, ThreatType } from './types'

const maxSafeInteger = BigInt(Number.MAX_SAFE_INTEGER)
const threatByNumber: Readonly<Partial<Record<number, ThreatType>>> = {
  1: 'MALWARE',
  2: 'SOCIAL_ENGINEERING',
  3: 'UNWANTED_SOFTWARE',
  4: 'POTENTIALLY_HARMFUL_APPLICATION',
}

class Reader {
  private offset = 0

  constructor(private readonly bytes: Uint8Array) {}

  get done(): boolean { return this.offset === this.bytes.length }

  varint(): bigint {
    let value = 0n
    for (let index = 0; index < 10; index++) {
      if (this.offset >= this.bytes.length) throw new SafeBrowsingError('INVALID_RESPONSE')
      const byte = this.bytes[this.offset++]
      if (byte === undefined) throw new SafeBrowsingError('INVALID_RESPONSE')
      if (index === 9 && (byte & 0xfe) !== 0) throw new SafeBrowsingError('INVALID_RESPONSE')
      value |= BigInt(byte & 0x7f) << BigInt(index * 7)
      if ((byte & 0x80) === 0) return value
    }
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }

  tag(): { field: number; wire: number } {
    const tag = this.varint()
    const field = Number(tag >> 3n)
    const wire = Number(tag & 7n)
    if (field <= 0) throw new SafeBrowsingError('INVALID_RESPONSE')
    return { field, wire }
  }

  data(): Uint8Array {
    const length = this.varint()
    if (length > maxSafeInteger) throw new SafeBrowsingError('INVALID_RESPONSE')
    const end = this.offset + Number(length)
    if (end > this.bytes.length) throw new SafeBrowsingError('INVALID_RESPONSE')
    const result = this.bytes.subarray(this.offset, end)
    this.offset = end
    return result
  }

  skip(wire: number): void {
    if (wire === 0) { this.varint(); return }
    if (wire === 1) { this.advance(8); return }
    if (wire === 2) { this.data(); return }
    if (wire === 5) { this.advance(4); return }
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }

  private advance(length: number): void {
    if (this.offset + length > this.bytes.length) throw new SafeBrowsingError('INVALID_RESPONSE')
    this.offset += length
  }
}

function requireWire(actual: number, expected: number): void {
  if (actual !== expected) throw new SafeBrowsingError('INVALID_RESPONSE')
}

function base64(bytes: Uint8Array): string {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function readDuration(bytes: Uint8Array): number {
  const reader = new Reader(bytes)
  let seconds = 0n
  let nanos = 0n
  while (!reader.done) {
    const { field, wire } = reader.tag()
    if (field === 1) { requireWire(wire, 0); seconds = reader.varint() }
    else if (field === 2) { requireWire(wire, 0); nanos = reader.varint() }
    else reader.skip(wire)
  }
  if (seconds > maxSafeInteger || nanos > 999_999_999n) {
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }
  const milliseconds = Number(seconds) * 1000 + Number(nanos) / 1_000_000
  if (!Number.isSafeInteger(Math.floor(milliseconds)) || !Number.isFinite(milliseconds)) {
    throw new SafeBrowsingError('INVALID_RESPONSE')
  }
  return milliseconds
}

function readAttributes(reader: Reader, wire: number): number[] {
  if (wire === 0) return [Number(reader.varint())]
  requireWire(wire, 2)
  const packed = new Reader(reader.data())
  const attributes: number[] = []
  while (!packed.done) attributes.push(Number(packed.varint()))
  return attributes
}

function readDetail(bytes: Uint8Array): ThreatType | null {
  const reader = new Reader(bytes)
  let threatNumber = 0
  const attributes: number[] = []
  while (!reader.done) {
    const { field, wire } = reader.tag()
    if (field === 1) { requireWire(wire, 0); threatNumber = Number(reader.varint()) }
    else if (field === 2) attributes.push(...readAttributes(reader, wire))
    else reader.skip(wire)
  }
  const threat = threatByNumber[threatNumber]
  if (threat === undefined || attributes.some(attribute => attribute !== 1 && attribute !== 2)) return null
  if (attributes.includes(1) || attributes.includes(2)) return null
  return threat
}

function readFullHash(bytes: Uint8Array): { fullHash: string; threats: readonly ThreatType[] } {
  const reader = new Reader(bytes)
  let hash: Uint8Array | null = null
  const threats = new Set<ThreatType>()
  while (!reader.done) {
    const { field, wire } = reader.tag()
    if (field === 1) { requireWire(wire, 2); hash = reader.data() }
    else if (field === 2) {
      requireWire(wire, 2)
      const threat = readDetail(reader.data())
      if (threat !== null) threats.add(threat)
    } else reader.skip(wire)
  }
  if (hash?.length !== 32) throw new SafeBrowsingError('INVALID_RESPONSE')
  return { fullHash: base64(hash), threats: [...threats] }
}

/** Decodes only the documented SearchHashesResponse fields and safely skips future fields. */
export function decodeHashSearchResponse(bytes: Uint8Array): HashSearchReply {
  const reader = new Reader(bytes)
  const matches = []
  let cacheDurationMs: number | null = null
  while (!reader.done) {
    const { field, wire } = reader.tag()
    if (field === 1) {
      requireWire(wire, 2)
      const match = readFullHash(reader.data())
      if (match.threats.length > 0) matches.push(match)
    } else if (field === 2) {
      requireWire(wire, 2)
      cacheDurationMs = readDuration(reader.data())
    } else reader.skip(wire)
  }
  if (cacheDurationMs === null) throw new SafeBrowsingError('INVALID_RESPONSE')
  return { matches, cacheDurationMs }
}
