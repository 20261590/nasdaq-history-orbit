export const threatTypes = [
  'MALWARE', 'SOCIAL_ENGINEERING', 'UNWANTED_SOFTWARE', 'POTENTIALLY_HARMFUL_APPLICATION',
] as const

export type ThreatType = typeof threatTypes[number]
export type ReputationStatus =
  | 'KNOWN_THREAT' | 'NO_KNOWN_THREAT' | 'NOT_CHECKED' | 'CHECK_FAILED' | 'STALE'
export type FailureCode =
  | 'BAD_REQUEST' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'RATE_LIMITED' | 'SERVER_ERROR'
  | 'TIMEOUT' | 'NETWORK' | 'INVALID_RESPONSE' | 'INVALID_URL'
  | 'CANCELLED' | 'REQUEST_LIMIT' | 'CONSENT_REQUIRED' | 'KEY_REQUIRED'

/** Raw URLs remain inside Security; results expose only the opaque local id. */
export interface ReputationTarget {
  readonly id: string
  readonly url: string
}
export interface ReputationResult {
  readonly id: string
  readonly status: ReputationStatus
  readonly threats: readonly ThreatType[]
  readonly checkedAt: number | null
  readonly expiresAt: number | null
  readonly error: FailureCode | null
  readonly httpStatus: number | null
}

export interface FullHashMatch {
  readonly fullHash: string
  readonly threats: readonly ThreatType[]
}

export interface HashSearchReply {
  readonly matches: readonly FullHashMatch[]
  readonly cacheDurationMs: number
}

export interface ReputationSnapshot {
  readonly results: readonly ReputationResult[]
  readonly total: number
  readonly completed: number
  readonly failed: number
  readonly unchecked: number
  readonly stale: number
  readonly failureCounts: Readonly<Partial<Record<FailureCode, number>>>
  readonly requests: number
  readonly running: boolean
  readonly lastCheckedAt: number | null
}

export interface ScanOptions {
  readonly apiKey: string
  readonly consent: boolean
  readonly forceRefresh?: boolean
  readonly onUpdate?: (snapshot: ReputationSnapshot) => void
}

export class SafeBrowsingError extends Error {
  constructor(readonly code: FailureCode, readonly httpStatus: number | null = null) {
    super(code)
    this.name = 'SafeBrowsingError'
  }
}
