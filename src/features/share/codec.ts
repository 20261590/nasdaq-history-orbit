import { Inflate, deflateSync, strFromU8, strToU8 } from 'fflate'
import { z } from 'zod'
import type { ShareInput, SharePeriod } from './types'

export const SHARE_FORMAT_VERSION = '1'
export const MAX_ENCODED_DATA_LENGTH = 16_384
export const MAX_DECOMPRESSED_BYTES = 65_536
export const QR_MAX_URL_LENGTH = 2_900

const nonNegInt = z.number().int().min(0).max(100_000_000)
const utcDay = z.number().int().min(0).max(100_000_000)

const sharePeriodSchema = z
  .strictObject({
    startDay: utcDay,
    endDayExclusive: z.number().int().min(1).max(100_000_001),
  })
  .refine((p) => p.endDayExclusive > p.startDay, {
    message: '종료일은 시작일보다 커야 합니다.',
  })

const shareSiteSchema = z.strictObject({
  rank: z.number().int().min(1).max(1_000),
  count: nonNegInt,
  share: z.number().finite().min(0).max(1),
})

const sharePeriodSummarySchema = z.strictObject({
  period: sharePeriodSchema,
  total: nonNegInt,
  uniqueSites: nonNegInt,
  locatedEvents: nonNegInt,
  unlocatedEvents: nonNegInt,
  hours: z.array(nonNegInt).length(24),
  weekdays: z.array(nonNegInt).length(7),
  countries: z
    .array(
      z.strictObject({
        code: z.string().min(1).max(32),
        count: nonNegInt,
      }),
    )
    .max(250),
})

export const shareInputSchema = z.strictObject({
  source: z.enum(['live', 'mock']),
  period: sharePeriodSchema.nullable(),
  total: nonNegInt,
  uniqueSites: nonNegInt,
  locatedSites: nonNegInt,
  locationRate: z.number().finite().min(0).max(1),
  topSites: z.array(shareSiteSchema).max(50),
  hours: z.array(nonNegInt).length(24),
  weekdays: z.array(nonNegInt).length(7),
  countries: z
    .array(
      z.strictObject({
        label: z.string().min(1).max(64),
        count: nonNegInt,
      }),
    )
    .max(250),
  comparison: z
    .strictObject({
      sourceTotal: nonNegInt,
      a: sharePeriodSummarySchema,
      b: sharePeriodSummarySchema,
    })
    .nullable(),
  activity: z.strictObject({
    total: nonNegInt,
    sessionGapMinutes: z.number().int().min(1).max(1_440),
    knownPairs: nonNegInt,
    unknownGaps: nonNegInt,
    domainSwitches: nonNegInt,
    sameDomainNavigation: nonNegInt,
    gapBuckets: z.array(nonNegInt).max(32),
    hours: z.array(nonNegInt).length(24),
    sessions: nonNegInt,
    lateNightEvents: nonNegInt,
  }),
  privacy: z.strictObject({
    analysisExcludedCount: nonNegInt,
    shareExcludedCount: nonNegInt,
    rawRecordsIncluded: z.literal(false),
    siteNamesIncluded: z.literal(false),
  }),
})

export type ShareDecodeResult =
  | { readonly ok: true; readonly data: ShareInput }
  | { readonly ok: false; readonly error: string }

function toBase64Url(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]
    if (byte !== undefined) {
      binary += String.fromCharCode(byte)
    }
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '')
}

function fromBase64Url(encoded: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]+$/.test(encoded) || encoded.length % 4 === 1) {
    throw new Error('공유 데이터에 허용되지 않은 문자가 포함되어 있습니다.')
  }
  const padded = encoded.replace(/-/g, '+').replace(/_/g, '/')
  const padLength = (4 - (padded.length % 4)) % 4
  const binary = atob(padded + '='.repeat(padLength))
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

function safeInflate(compressed: Uint8Array, maxBytes: number): Uint8Array {
  const chunks: Uint8Array[] = []
  let totalLength = 0

  const inflater = new Inflate((chunk) => {
    totalLength += chunk.byteLength
    if (totalLength > maxBytes) {
      throw new Error('압축 해제 크기가 허용 한도를 초과했습니다.')
    }
    chunks.push(chunk)
  })

  inflater.push(compressed, true)

  const merged = new Uint8Array(totalLength)
  let offset = 0
  for (const chunk of chunks) {
    merged.set(chunk, offset)
    offset += chunk.byteLength
  }
  return merged
}

export function encodeShareInput(input: ShareInput): string {
  const validated = shareInputSchema.parse(input)
  const rawBytes = strToU8(JSON.stringify(validated))
  const compressed = deflateSync(rawBytes, { level: 9 })
  const encoded = toBase64Url(compressed)
  if (encoded.length > MAX_ENCODED_DATA_LENGTH) {
    throw new Error('공유 요약 데이터 크기가 허용 한도를 초과했습니다.')
  }
  return encoded
}

export function buildShareUrl(input: ShareInput, baseUrl?: string): string {
  const encoded = encodeShareInput(input)
  const sourceUrl = baseUrl ?? (typeof window !== 'undefined' ? window.location.href : undefined)
  if (!sourceUrl) {
    throw new Error('공유 URL의 기준 주소를 확인할 수 없습니다.')
  }

  let url: URL
  try {
    url = typeof window === 'undefined'
      ? new URL(sourceUrl)
      : new URL(sourceUrl, window.location.href)
  } catch {
    throw new Error('공유 URL의 기준 주소가 올바르지 않습니다.')
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('공유 URL은 HTTP 또는 HTTPS 주소여야 합니다.')
  }

  // Keep a GitHub Pages project pathname, but never copy query credentials or an old fragment.
  url.username = ''
  url.password = ''
  url.search = ''
  url.hash = `v=${SHARE_FORMAT_VERSION}&d=${encoded}`
  return url.toString()
}

export function hasShareFragment(fragment: string): boolean {
  const value = fragment.startsWith('#') ? fragment.slice(1) : fragment
  const params = new URLSearchParams(value)
  return params.has('v') || params.has('d')
}

export function parseShareFragment(fragment: string): ShareDecodeResult {
  try {
    const value = fragment.startsWith('#') ? fragment.slice(1) : fragment
    if (value.length > MAX_ENCODED_DATA_LENGTH + 64) {
      throw new Error('공유 데이터 크기가 허용 한도를 초과했습니다.')
    }

    const params = new URLSearchParams(value)
    const keys = [...params.keys()]
    if (keys.some((key) => key !== 'v' && key !== 'd')) {
      throw new Error('공유 링크에 알 수 없는 항목이 포함되어 있습니다.')
    }
    if (params.getAll('v').length !== 1 || params.getAll('d').length !== 1) {
      throw new Error('공유 링크에 버전 또는 데이터가 없거나 중복되어 있습니다.')
    }
    if (params.get('v') !== SHARE_FORMAT_VERSION) {
      throw new Error('지원하지 않는 공유 데이터 버전입니다.')
    }

    const encoded = params.get('d') ?? ''
    if (encoded.length === 0) {
      throw new Error('공유 데이터가 비어 있습니다.')
    }
    if (encoded.length > MAX_ENCODED_DATA_LENGTH) {
      throw new Error('공유 데이터 크기가 허용 한도를 초과했습니다.')
    }

    const raw = safeInflate(fromBase64Url(encoded), MAX_DECOMPRESSED_BYTES)
    const parsed: unknown = JSON.parse(strFromU8(raw))
    const validated = shareInputSchema.safeParse(parsed)
    if (!validated.success) {
      throw new Error('공유 데이터의 형식이 올바르지 않습니다.')
    }
    return { ok: true, data: validated.data }
  } catch (error: unknown) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '공유 데이터를 복원하지 못했습니다.',
    }
  }
}

export function formatUtcPeriod(period: SharePeriod | null): string {
  if (period === null) return '기간 정보 없음'

  const start = new Date(period.startDay * 86_400_000).toISOString().slice(0, 10)
  const end = new Date((period.endDayExclusive - 1) * 86_400_000)
    .toISOString()
    .slice(0, 10)
  return start === end ? `${start} (UTC)` : `${start} — ${end} (UTC)`
}

export function formatPercent(value: number): string {
  const percent = value * 100
  return `${percent.toFixed(Number.isInteger(percent) ? 0 : 1)}%`
}

export function findPeakHour(hours: readonly number[]): number | null {
  let peakHour: number | null = null
  let peakCount = 0
  for (let hour = 0; hour < hours.length; hour += 1) {
    const count = hours[hour] ?? 0
    if (count > peakCount) {
      peakHour = hour
      peakCount = count
    }
  }
  return peakHour
}
