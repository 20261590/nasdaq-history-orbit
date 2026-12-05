<script setup lang="ts">
import { computed, nextTick, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { Visit } from '../../../shared/types'
import { loopDialogFocus } from '../../../shared/utils/dialog-focus'
import type { MaskedSecurityRow } from '../core/security'
import { deploymentSafeBrowsingApiKey, selectSafeBrowsingApiKey } from '../safe-browsing/api-key'
import { SafeBrowsingEngine } from '../safe-browsing/engine'
import { SafeBrowsingError } from '../safe-browsing/types'
import type { FailureCode, ReputationResult, ReputationStatus, ThreatType } from '../safe-browsing/types'

const props = defineProps<{ visits: readonly Visit[]; maskedRows: readonly MaskedSecurityRow[] }>()
const emit = defineEmits<{
  summary: [value: { targets: number; completed: number; threats: number; failed: number; unchecked: number }]
}>()
const engine = new SafeBrowsingEngine()
const state = shallowRef(engine.snapshot())
const personalApiKey = ref('')
const consent = ref(false)
const consentDialog = ref<HTMLDialogElement>()
const detailsOpen = ref(false)
const page = ref(0)
const statusFilter = ref<ReputationStatus | ''>('')
const message = ref('')
const pageSize = 12
let generation = 0
let alive = true
let freshnessTimer: ReturnType<typeof setTimeout> | undefined
const labels: Readonly<Record<ReputationStatus, string>> = {
  KNOWN_THREAT: '알려진 위협 정보 일치', NO_KNOWN_THREAT: '알려진 위협 미발견',
  NOT_CHECKED: '미검사', CHECK_FAILED: '검사 실패', STALE: '재검사 필요',
}
const threatLabels: Readonly<Record<ThreatType, string>> = {
  MALWARE: '악성코드', SOCIAL_ENGINEERING: '피싱·사회공학',
  UNWANTED_SOFTWARE: '원치 않는 소프트웨어', POTENTIALLY_HARMFUL_APPLICATION: '유해할 수 있는 앱',
}
const failureLabels: Readonly<Record<FailureCode, string>> = {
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
const targets = computed(() => {
  const masks = new Map(props.maskedRows.map(row => [row.order, row]))
  const seen = new Set<string>()
  return props.visits.flatMap(visit => {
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
const summary = computed(() => ({
  targets: targets.value.length, completed: state.value.completed, threats: counts.value.KNOWN_THREAT,
  failed: state.value.failed, unchecked: state.value.unchecked,
}))
watch(summary, value => emit('summary', value), { immediate: true })
const failureSummary = computed(() => Object.entries(state.value.failureCounts)
  .filter((entry): entry is [FailureCode, number] => entry[1] !== undefined && entry[1] > 0)
  .map(([code, count]) => ({ code, count, label: failureLabels[code] })))
const wholeServiceFailure = computed(() => !state.value.running && state.value.requests > 0
  && state.value.completed === 0 && state.value.failed > 0)
const filtered = computed(() => rows.value.filter(row => !statusFilter.value || row.result.status === statusFilter.value))
const apiKeySelection = computed(() => selectSafeBrowsingApiKey(deploymentSafeBrowsingApiKey, personalApiKey.value))
const hasDeploymentKey = deploymentSafeBrowsingApiKey.length > 0
const canScan = computed(() => consent.value && apiKeySelection.value.source !== 'missing'
  && targets.value.length > 0 && !state.value.running)
const dateText = (time: number | null) => time === null ? '검사 기록 없음' : new Date(time).toISOString().replace('T', ' ').replace('Z', ' UTC')
function refresh() {
  clearTimeout(freshnessTimer)
  state.value = engine.snapshot()
  const deadline = state.value.results.reduce((earliest, row) =>
    row.status === 'KNOWN_THREAT' || row.status === 'NO_KNOWN_THREAT'
      ? Math.min(earliest, row.expiresAt ?? 0, (row.checkedAt ?? 0) + 30 * 60_000) : earliest, Infinity)
  if (Number.isFinite(deadline)) freshnessTimer = setTimeout(refresh, Math.max(1, deadline - Date.now()))
}
function clearResults() {
  generation++
  engine.clear()
  message.value = ''
  page.value = 0
  refresh()
}
function cancel() { engine.cancel(); refresh() }
function forget() { clearResults(); personalApiKey.value = ''; consent.value = false }
function requestScan(forceRefresh = false) {
  if (!consent.value) { consentDialog.value?.showModal(); return }
  void scan(forceRefresh)
}
async function acceptAndScan() {
  consent.value = true
  consentDialog.value?.close()
  await nextTick()
  await scan(false)
}
async function scan(forceRefresh = false) {
  if (!canScan.value) return
  const run = ++generation
  message.value = ''
  try {
    await engine.scan(targets.value.map(({ id, url }) => ({ id, url })), {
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
watch([() => props.visits, () => props.maskedRows, personalApiKey], clearResults, { flush: 'sync' })
watch(consent, value => { if (!value) clearResults() })
watch(statusFilter, () => { page.value = 0 })
onUnmounted(() => { alive = false; generation++; engine.clear(); clearTimeout(freshnessTimer); personalApiKey.value = '' })
</script>

<template>
  <section class="reputation-panel" aria-labelledby="reputation-title">
    <header class="reputation-heading">
      <div><h2 id="reputation-title">Google 위험 검사</h2><p class="muted">해시 일부로 알려진 위협을 확인합니다.</p></div>
      <div class="actions">
        <button class="primary" :disabled="state.running || !targets.length" @click="requestScan(false)">{{ state.running ? '검사 중' : '위험 검사' }}</button>
        <button v-if="consent && state.results.length" :disabled="state.running" @click="requestScan(true)">재검사</button>
        <button v-if="state.running" @click="cancel">중단</button>
      </div>
    </header>

    <p v-if="!hasDeploymentKey" data-testid="safe-browsing-key-status" class="warning" role="status">배포 키 미설정 · 검사 시작 시 개인 키가 필요합니다.</p>
    <p v-else data-testid="safe-browsing-key-status" class="small muted" role="status">배포 키 사용 가능</p>
    <p v-if="wholeServiceFailure" class="warning" role="alert">Google 확인에 성공한 URL이 없습니다. 실패 결과는 안전으로 처리하지 않았습니다.</p>
    <p v-if="message" role="alert">{{ message }}</p>

    <div class="scan-status" role="status">
      <span>{{ state.running ? '검사 중' : state.completed ? '검사 완료' : '검사 전' }}</span>
      <strong>{{ state.completed }} / {{ targets.length }}</strong>
      <span>요청 {{ state.requests }}회</span>
      <span v-if="consent">외부 조회 동의됨</span>
    </div>

    <button v-if="state.results.length || state.failed" class="detail-toggle" :aria-expanded="detailsOpen" @click="detailsOpen = !detailsOpen">{{ detailsOpen ? '검사 결과 닫기' : '검사 결과 상세' }}</button>
    <div v-show="detailsOpen" class="reputation-details">
      <dl class="reputation-metrics">
        <div><dt>대상</dt><dd>{{ targets.length }}</dd></div>
        <div><dt>위협</dt><dd>{{ counts.KNOWN_THREAT }}</dd></div>
        <div><dt>미발견</dt><dd>{{ counts.NO_KNOWN_THREAT }}</dd></div>
        <div><dt>실패</dt><dd>{{ counts.CHECK_FAILED }}</dd></div>
        <div><dt>미검사</dt><dd>{{ counts.NOT_CHECKED }}</dd></div>
        <div><dt>재검사 필요</dt><dd>{{ counts.STALE }}</dd></div>
      </dl>
      <ul v-if="failureSummary.length" class="failure-summary"><li v-for="failure in failureSummary" :key="failure.code"><strong>{{ failure.code }}</strong> {{ failure.count }}건 · {{ failure.label }}</li></ul>
      <p class="small muted">마지막 정상 검사: {{ dateText(state.lastCheckedAt) }}</p>
      <label>결과 필터<select v-model="statusFilter"><option value="">전체 상태</option><option v-for="(label, status) in labels" :key="status" :value="status">{{ label }}</option></select></label>
      <ol class="reputation-results">
        <li v-for="row in filtered.slice(page * pageSize, (page + 1) * pageSize)" :key="row.id" :data-reputation-status="row.result.status">
          <strong>{{ row.siteLabel }}</strong><span>{{ labels[row.result.status] }} · {{ row.result.status }}</span>
          <p class="masked-preview">{{ row.maskedUrl }}</p>
          <p v-if="row.result.status === 'KNOWN_THREAT'" class="warning">위험 가능성: {{ row.result.threats.map(type => threatLabels[type]).join(', ') }}. 실제 악성 여부를 보장하지 않습니다.</p>
          <p v-if="row.result.error" class="small"><strong>{{ row.result.error }}</strong><template v-if="row.result.httpStatus !== null"> · HTTP {{ row.result.httpStatus }}</template> · {{ failureLabels[row.result.error] }}</p>
          <p class="small muted">{{ dateText(row.result.checkedAt) }}</p>
        </li>
      </ol>
      <nav v-if="filtered.length > pageSize" class="actions" aria-label="위험 검사 결과 페이지"><button :disabled="page === 0" @click="page--">이전</button><span>{{ page + 1 }} / {{ Math.ceil(filtered.length / pageSize) }}</span><button :disabled="(page + 1) * pageSize >= filtered.length" @click="page++">다음</button></nav>
    </div>

    <details class="privacy-details"><summary>검사 방식과 개인정보</summary>
      <div class="detail-copy">
        <p>URL에서 계산한 SHA-256 해시 접두사 4바이트만 Google에 전송합니다. 접두사만으로도 URL 후보가 좁혀질 수 있고 Google은 요청 IP, API 키와 웹 원점을 확인할 수 있습니다.</p>
        <p>결과는 안전을 보증하지 않습니다. Safe Browsing은 비상업적 이용 조건이 적용되며, 공개 배포 키는 번들에 노출되므로 API·웹 원점·할당량 제한이 필요합니다. 일반 검사는 유효한 캐시를 재사용합니다.</p>
        <p><a href="https://developers.google.com/safe-browsing/terms" target="_blank" rel="noopener noreferrer">Google 이용 약관</a> · <a href="https://developers.google.com/safe-browsing/v4/advisory" target="_blank" rel="noopener noreferrer">Advisory provided by Google</a></p>
      </div>
    </details>
    <button v-if="consent" class="text-action" @click="forget">동의 철회 및 검사 결과 삭제</button>

    <dialog ref="consentDialog" class="consent-dialog" aria-labelledby="safe-consent-title" @keydown="loopDialogFocus">
      <div class="dialog-title"><h2 id="safe-consent-title">Google 위험 검사</h2><button aria-label="위험 검사 안내 닫기" @click="consentDialog?.close()">닫기</button></div>
      <p>URL에서 계산한 해시 일부를 Google에 전송해 알려진 위협을 확인합니다.</p>
      <p class="small muted">전송 정보는 해시 접두사 4바이트입니다. Google은 요청 IP, API 키와 웹 원점도 볼 수 있습니다.</p>
      <details><summary>자세히 보기</summary><div class="detail-copy">
        <p>SHA-256 해시 접두사 4바이트를 전송합니다. 접두사만으로 URL 후보가 좁혀질 수 있으며 Google은 요청 IP, API 키와 웹 원점을 볼 수 있습니다.</p>
        <p>검사 결과는 사이트의 안전을 보증하지 않습니다. 비상업적 이용 조건, 요청량 제한과 캐시 정책이 적용됩니다. 공개 배포 키는 Safe Browsing API와 이 웹 원점으로 제한해야 합니다.</p>
      </div></details>
      <label v-if="!hasDeploymentKey" class="key-field">개인 Safe Browsing API 키<input v-model="personalApiKey" type="password" autocomplete="off" spellcheck="false" maxlength="256"></label>
      <div class="dialog-actions"><button @click="consentDialog?.close()">취소</button><button class="primary" :disabled="apiKeySelection.source === 'missing'" @click="acceptAndScan">동의하고 시작</button></div>
    </dialog>
  </section>
</template>

<style scoped>
.reputation-panel { display: grid; gap: 16px; min-width: 0; padding-block: 28px; border-top: 1px solid var(--border); }
.reputation-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.reputation-heading p { margin-top: 4px; }
.scan-status { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; padding: 12px 0; border-block: 1px solid var(--border); color: var(--muted); font-size: 14px; }
.scan-status strong { color: var(--text); font-variant-numeric: tabular-nums; }
.detail-toggle, .text-action { justify-self: start; background: transparent; }
.reputation-details { display: grid; gap: 16px; }
.reputation-metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(110px, 1fr)); gap: 16px; }
.reputation-metrics dt { color: var(--muted); font-size: 14px; }
.reputation-metrics dd { margin: 2px 0 0; font-size: 20px; font-variant-numeric: tabular-nums; }
.failure-summary { display: grid; gap: 6px; font-size: 14px; }
.reputation-results { display: grid; }
.reputation-results li { min-width: 0; display: grid; gap: 6px; padding-block: 16px; border-bottom: 1px solid var(--border); }
.masked-preview, .reputation-results strong { overflow-wrap: anywhere; }
.privacy-details { border-top: 1px solid var(--border); }
.detail-copy { display: grid; gap: 12px; color: var(--muted); font-size: 14px; }
.key-field { margin-top: 16px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
@media (max-width: 600px) { .reputation-heading { align-items: stretch; flex-direction: column; } .reputation-heading .actions > * { flex: 1; } }
</style>
