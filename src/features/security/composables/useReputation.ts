import { computed, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { InjectionKey, Ref } from 'vue'
import type { Visit } from '../../../shared/types'
import type { MaskedSecurityRow } from '../core/security'
import { deploymentSafeBrowsingApiKey, selectSafeBrowsingApiKey } from '../safe-browsing/api-key'
import type { SafeBrowsingEngine } from '../safe-browsing/engine'
import { SafeBrowsingError } from '../safe-browsing/types'
import type { FailureCode, ReputationResult, ReputationSnapshot, ReputationStatus } from '../safe-browsing/types'

export const failureLabels: Readonly<Record<FailureCode, string>> = {
  BAD_REQUEST: '요청 형식이 Google Safe Browsing v5 명세와 맞지 않습니다.',
  UNAUTHENTICATED: 'API 키 인증에 실패했습니다. 키가 유효한지 확인해 주세요.',
  FORBIDDEN: 'API 사용 설정·웹사이트 제한·Safe Browsing API 권한을 확인해 주세요.',
  RATE_LIMITED: 'Google 호출 한도를 초과했습니다. 잠시 후 다시 검사해 주세요.',
  SERVER_ERROR: 'Google Safe Browsing 서비스가 요청을 처리하지 못했습니다.',
  TIMEOUT: 'Google 응답 시간이 초과되었습니다.', NETWORK: '네트워크·CORS·CSP 설정을 확인해 주세요.',
  INVALID_RESPONSE: 'Google 응답을 검증하지 못했습니다.', INVALID_URL: 'URL 해시 표현을 만들지 못했습니다.',
  CANCELLED: '검사가 중단되었습니다.', REQUEST_LIMIT: '이번 검사의 요청 상한에 도달했습니다.',
  CONSENT_REQUIRED: '외부 조회 동의가 필요합니다.', KEY_REQUIRED: '개인 API 키가 필요합니다.',
}

/**
 * Session-wide Google Safe Browsing state shared by the upload consent, the security panel and the globe.
 * Raw URLs stay inside Security; consumers only see visit orders, registrable domains and masked rows.
 */
const emptySnapshot: ReputationSnapshot = {
  results: [], total: 0, completed: 0, failed: 0, unchecked: 0, stale: 0, failureCounts: {},
  requests: 0, running: false, lastCheckedAt: null,
}

export function useReputation(visits: Ref<readonly Visit[]>, maskedRows: Ref<readonly MaskedSecurityRow[]>) {
  // The engine (and its response validator) loads on the first scan, keeping it out of the initial bundle.
  let engine: SafeBrowsingEngine | undefined
  let engineLoad: Promise<SafeBrowsingEngine> | undefined
  const loadEngine = () => engineLoad ??= import('../safe-browsing/engine')
    .then(module => (engine = new module.SafeBrowsingEngine()))
  const state = shallowRef<ReputationSnapshot>(emptySnapshot)
  const personalApiKey = ref('')
  const consent = ref(false)
  const message = ref('')
  const hasDeploymentKey = deploymentSafeBrowsingApiKey.length > 0
  let generation = 0
  let alive = true
  let freshnessTimer: ReturnType<typeof setTimeout> | undefined

  const targets = computed(() => {
    const masks = new Map(maskedRows.value.map(row => [row.order, row]))
    const seen = new Set<string>()
    return visits.value.flatMap(visit => {
      const mask = masks.get(visit.order)
      if (!visit.url || !mask || seen.has(visit.url)) return []
      seen.add(visit.url)
      return [{ id: `record-${visit.order}`, url: visit.url, maskedUrl: mask.maskedUrl, siteLabel: mask.siteLabel }]
    })
  })
  const rows = computed(() => {
    const results = new Map(state.value.results.map(result => [result.id, result]))
    return targets.value.map(({ id, maskedUrl, siteLabel }) => ({
      id, maskedUrl, siteLabel,
      result: results.get(id) ?? { id, status: 'NOT_CHECKED', threats: [], checkedAt: null,
        expiresAt: null, error: null, httpStatus: null } satisfies ReputationResult,
    }))
  })
  const counts = computed(() => {
    const result: Record<ReputationStatus, number> = { KNOWN_THREAT: 0, NO_KNOWN_THREAT: 0, NOT_CHECKED: 0, CHECK_FAILED: 0, STALE: 0 }
    for (const row of rows.value) result[row.result.status]++
    return result
  })
  // Every visit sharing a flagged URL is flagged, not only the first one that was sent for checking.
  const threatOrders = computed<ReadonlySet<number>>(() => {
    const flagged = new Set(state.value.results.filter(result => result.status === 'KNOWN_THREAT').map(result => result.id))
    const urls = new Set(targets.value.filter(target => flagged.has(target.id)).map(target => target.url))
    return new Set(visits.value.filter(visit => visit.url && urls.has(visit.url)).map(visit => visit.order))
  })
  const threatDomains = computed<ReadonlySet<string>>(() =>
    new Set(visits.value.filter(visit => threatOrders.value.has(visit.order)).map(visit => visit.domain)))
  const apiKeySelection = computed(() => selectSafeBrowsingApiKey(deploymentSafeBrowsingApiKey, personalApiKey.value))
  const canScan = computed(() => consent.value && apiKeySelection.value.source !== 'missing'
    && targets.value.length > 0 && !state.value.running)

  function refresh() {
    clearTimeout(freshnessTimer)
    state.value = engine?.snapshot() ?? emptySnapshot
    const deadline = state.value.results.reduce((earliest, row) =>
      row.status === 'KNOWN_THREAT' || row.status === 'NO_KNOWN_THREAT'
        ? Math.min(earliest, row.expiresAt ?? 0, (row.checkedAt ?? 0) + 30 * 60_000) : earliest, Infinity)
    if (Number.isFinite(deadline)) freshnessTimer = setTimeout(refresh, Math.max(1, deadline - Date.now()))
  }
  function clearResults() {
    generation++
    engine?.clear()
    message.value = ''
    refresh()
  }
  function cancel() { generation++; engine?.cancel(); refresh() }
  function accept() { consent.value = true }
  function forget() { clearResults(); personalApiKey.value = ''; consent.value = false }
  async function scan(forceRefresh = false) {
    if (!canScan.value) return
    const run = ++generation
    message.value = ''
    try {
      const loaded = await loadEngine()
      if (!alive || run !== generation) return
      await loaded.scan(targets.value.map(({ id, url }) => ({ id, url })), {
        apiKey: apiKeySelection.value.key, consent: consent.value, forceRefresh,
        onUpdate: () => { if (alive && run === generation) refresh() },
      })
      if (alive && run === generation) refresh()
    } catch (error) {
      if (!(error instanceof Error)) throw error
      if (alive && run === generation) {
        message.value = error instanceof SafeBrowsingError ? failureLabels[error.code] : '검사를 완료하지 못했습니다.'
        refresh()
      }
    }
  }
  // A new history or changed exclusions re-run the check automatically once consent exists;
  // the session cache keeps already-checked prefixes from being requested again.
  watch(targets, () => {
    if (consent.value && targets.value.length && apiKeySelection.value.source !== 'missing') {
      engine?.cancel()
      void scan(false)
    } else {
      generation++
      engine?.cancel()
      message.value = ''
      refresh()
    }
  })
  watch(personalApiKey, () => { if (!consent.value) clearResults() })
  watch(consent, value => { if (!value) clearResults() })
  onUnmounted(() => { alive = false; generation++; engine?.clear(); clearTimeout(freshnessTimer); personalApiKey.value = '' })

  return {
    state, personalApiKey, consent, message, hasDeploymentKey, targets, rows, counts,
    threatOrders, threatDomains, apiKeySelection, canScan, accept, cancel, forget, scan,
  }
}

export type Reputation = ReturnType<typeof useReputation>
export const reputationKey: InjectionKey<Reputation> = Symbol('reputation')
