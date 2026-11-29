import { describe, expect, it } from 'vitest'
import { deflateSync, strToU8 } from 'fflate'
import {
  buildShareUrl,
  encodeShareInput,
  findPeakHour,
  formatPercent,
  formatUtcPeriod,
  hasShareFragment,
  parseShareFragment,
} from '../src/features/share/codec'
import { generateQrPng } from '../src/features/share/artifacts'
import type { ShareInput } from '../src/features/share/types'

const sampleInput: ShareInput = {
  source: 'live',
  period: { startDay: 20400, endDayExclusive: 20407 },
  total: 120,
  uniqueSites: 18,
  locatedSites: 15,
  locationRate: 0.833,
  topSites: [
    { rank: 1, count: 40, share: 0.333 },
    { rank: 2, count: 25, share: 0.208 },
  ],
  hours: Array.from({ length: 24 }, (_, h) => (h === 22 ? 30 : 4)),
  weekdays: [10, 20, 15, 25, 20, 15, 15],
  countries: [
    { label: 'South Korea', count: 10 },
    { label: 'United States', count: 5 },
  ],
  comparison: null,
  activity: {
    total: 120,
    sessionGapMinutes: 30,
    knownPairs: 100,
    unknownGaps: 5,
    domainSwitches: 42,
    sameDomainNavigation: 58,
    gapBuckets: [30, 20, 10, 5],
    hours: Array.from({ length: 24 }, (_, h) => (h === 22 ? 30 : 4)),
    sessions: 14,
    lateNightEvents: 18,
  },
  privacy: {
    analysisExcludedCount: 3,
    shareExcludedCount: 2,
    rawRecordsIncluded: false,
    siteNamesIncluded: false,
  },
}

describe('share codec and artifacts', () => {
  it('encodes and decodes ShareInput via URL fragment', () => {
    const url = buildShareUrl(sampleInput, 'https://example.com/orbit/')
    const hash = new URL(url).hash
    const decoded = parseShareFragment(hash)

    expect(decoded.ok).toBe(true)
    if (decoded.ok) {
      expect(decoded.data).toEqual(sampleInput)
    }
    expect(hasShareFragment(hash)).toBe(true)
  })

  it('preserves a Pages subpath while dropping query credentials and old fragments', () => {
    const url = buildShareUrl(
      sampleInput,
      'https://user:password@example.com/nasdaq-history-orbit/?token=secret#old',
    )
    const parsed = new URL(url)

    expect(parsed.pathname).toBe('/nasdaq-history-orbit/')
    expect(parsed.search).toBe('')
    expect(parsed.username).toBe('')
    expect(parsed.password).toBe('')
    expect(parsed.hash).toMatch(/^#v=1&d=[A-Za-z0-9_-]+$/)
  })

  it('uses unpadded Base64URL and rejects fields outside the strict contract', () => {
    const encoded = encodeShareInput(sampleInput)
    expect(encoded).toMatch(/^[A-Za-z0-9_-]+$/)
    expect(encoded).not.toContain('=')

    const privateInput = {
      ...sampleInput,
      url: 'https://example.com/?token=never-share',
      ip: '203.0.113.8',
    }
    expect(() => encodeShareInput(privateInput)).toThrow()
  })

  it('rejects unsupported versions and corrupted payloads', () => {
    expect(parseShareFragment('#v=99&d=abc').ok).toBe(false)
    expect(parseShareFragment('#v=1&d=!!!invalid!!!').ok).toBe(false)
    expect(parseShareFragment('#v=1').ok).toBe(false)
    expect(parseShareFragment('#v=1&v=1&d=abc').ok).toBe(false)
    expect(parseShareFragment('#v=1&d=abc&token=secret').ok).toBe(false)
  })

  it('bounds decompression before parsing untrusted data', () => {
    const bomb = Buffer.from(deflateSync(strToU8('x'.repeat(65_537)))).toString('base64url')
    const result = parseShareFragment(`#v=1&d=${bomb}`)

    expect(result).toEqual({
      ok: false,
      error: '압축 해제 크기가 허용 한도를 초과했습니다.',
    })
  })

  it('formats UTC period excluding endDayExclusive', () => {
    expect(formatUtcPeriod({ startDay: 20400, endDayExclusive: 20401 })).toBe(
      '2025-11-08 (UTC)',
    )
    expect(formatUtcPeriod(null)).toBe('기간 정보 없음')
    expect(formatUtcPeriod({ startDay: 20400, endDayExclusive: 20403 })).toBe(
      '2025-11-08 — 2025-11-10 (UTC)',
    )
    expect(formatPercent(0.833)).toBe('83.3%')
    expect(findPeakHour(Array(24).fill(0))).toBeNull()
    expect(findPeakHour(sampleInput.activity.hours)).toBe(22)
  })

  it('generates QR PNG blob', async () => {
    const url = buildShareUrl(sampleInput, 'https://example.com/orbit/')
    const blob = await generateQrPng(url)
    expect(blob.type).toBe('image/png')
    expect(blob.size).toBeGreaterThan(100)
    expect([...new Uint8Array(await blob.arrayBuffer()).slice(0, 8)]).toEqual([
      137, 80, 78, 71, 13, 10, 26, 10,
    ])
  })
})
