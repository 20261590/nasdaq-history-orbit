<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Visit } from '../../../shared/types'
import type { ExclusionChange, FindingType, SecurityReport, Severity } from '../core/security'
import ThreatPanel from './ThreatPanel.vue'

const props = defineProps<{
  report: SecurityReport | null
  reputationVisits: readonly Visit[]
  analysisExcludedOrders: readonly number[]
  shareExcludedOrders: readonly number[]
  unavailableReason?: string
}>()
const emit = defineEmits<{
  'exclusion-change': [change: ExclusionChange]
  'share-request': []
}>()
const levels: readonly Severity[] = ['priority', 'caution', 'reference', 'none']
const types: readonly FindingType[] = ['authentication', 'password', 'session', 'email', 'phone', 'identifier']
const levelLabels: Readonly<Record<Severity, string>> = {
  priority: '검토 우선', caution: '주의', reference: '참고', none: '탐지 항목 없음',
}
const typeLabels: Readonly<Record<FindingType, string>> = {
  authentication: '인증 정보', password: '비밀번호', session: '세션 정보',
  email: '이메일 주소', phone: '전화번호', identifier: '식별자',
}
const levelFilter = ref<Severity | ''>('')
const typeFilter = ref<FindingType | ''>('')
const detailsOpen = ref(false)
const threatSummary = ref({ targets: 0, completed: 0, threats: 0, failed: 0, unchecked: 0 })
const page = ref(0)
const pageSize = 12
const number = (value: number) => value.toLocaleString('ko-KR')
const rows = computed(() => props.report?.rows.filter(row =>
  (!levelFilter.value || row.severity === levelFilter.value)
  && (!typeFilter.value || row.findings.some(finding => finding.type === typeFilter.value))) ?? [])
watch([levelFilter, typeFilter, () => props.report], () => { page.value = 0 })
</script>

<template>
  <section class="security-panel" aria-labelledby="security-title">
    <header class="security-heading"><div><h1 id="security-title">보안</h1><p class="muted">로컬 개인정보 검토와 Google 위협 검사를 분리해 확인합니다.</p></div><button class="primary" @click="emit('share-request')">결과 공유</button></header>
    <p v-if="!report" class="unavailable" role="status">{{ unavailableReason || '보안 검토를 사용할 수 없습니다. 원본 방문기록을 불러와 주세요.' }}</p>
    <template v-else>
      <dl class="security-overview" aria-label="보안 점검 요약">
        <div><dt>검사 대상</dt><dd>{{ number(threatSummary.targets) }}건</dd></div>
        <div><dt>알려진 위협</dt><dd>{{ number(threatSummary.threats) }}건</dd></div>
        <div><dt>개인정보 검토</dt><dd>{{ number(report.totals.flagged) }}건</dd></div>
        <div><dt>검사 실패</dt><dd>{{ number(threatSummary.failed) }}건</dd></div>
      </dl>

      <section class="local-review" aria-labelledby="local-review-title">
        <div class="section-row"><div><h2 id="local-review-title">기기 내 URL 검토</h2><p class="small muted">원본 URL을 외부로 보내지 않고 민감정보 형태를 찾습니다.</p></div><button :aria-expanded="detailsOpen" @click="detailsOpen = !detailsOpen">{{ detailsOpen ? '상세 닫기' : '상세 보기' }}</button></div>
        <div v-show="detailsOpen" class="local-details">
          <dl class="local-metrics">
            <div><dt>검토 가능</dt><dd>{{ number(report.totals.inspected) }}건</dd></div>
            <div><dt>검토 불가</dt><dd>{{ number(report.totals.unavailable) }}건</dd></div>
            <div><dt>탐지 기록</dt><dd>{{ number(report.totals.flagged) }}건</dd></div>
          </dl>
          <div class="count-groups">
            <section><h3>검토 수준</h3><dl class="counts"><div v-for="level in levels" :key="level"><dt>{{ levelLabels[level] }}</dt><dd>{{ number(report.totals.byLevel[level]) }}건</dd></div></dl></section>
            <section><h3>탐지 항목</h3><dl class="counts"><div v-for="type in types" :key="type"><dt>{{ typeLabels[type] }}</dt><dd>{{ number(report.totals.byType[type]) }}건</dd></div></dl></section>
          </div>
          <div class="filters">
            <label>검토 수준<select v-model="levelFilter"><option value="">전체 수준</option><option v-for="level in levels" :key="level" :value="level">{{ levelLabels[level] }}</option></select></label>
            <label>탐지 종류<select v-model="typeFilter"><option value="">전체 종류</option><option v-for="type in types" :key="type" :value="type">{{ typeLabels[type] }}</option></select></label>
          </div>
          <p class="small muted" role="status">{{ number(rows.length) }}건 · 한 페이지 {{ pageSize }}건</p>
          <ol class="finding-list" :start="page * pageSize + 1">
            <li v-for="row in rows.slice(page * pageSize, (page + 1) * pageSize)" :key="row.order">
              <div class="finding-heading"><strong>{{ row.siteLabel }}</strong><span>{{ row.day }} UTC · {{ levelLabels[row.severity] }}</span></div>
              <p class="masked-preview">{{ row.maskedUrl }}</p>
              <p class="small">탐지: {{ row.findings.length ? row.findings.map(finding => typeLabels[finding.type]).join(', ') : levelLabels.none }}</p>
              <div class="exclusions">
                <label class="check"><input type="checkbox" :checked="analysisExcludedOrders.includes(row.order)" @change="emit('exclusion-change', { order: row.order, scope: 'analysis', excluded: !analysisExcludedOrders.includes(row.order) })"> 분석에서 제외</label>
                <label class="check"><input type="checkbox" :checked="shareExcludedOrders.includes(row.order)" @change="emit('exclusion-change', { order: row.order, scope: 'share', excluded: !shareExcludedOrders.includes(row.order) })"> 공유에서만 제외</label>
              </div>
            </li>
          </ol>
          <p v-if="!rows.length" class="muted">선택한 조건에 해당하는 기록이 없습니다.</p>
          <nav v-if="rows.length > pageSize" class="pager" aria-label="검토 기록 페이지"><button :disabled="page === 0" @click="page--">이전</button><span>{{ page + 1 }} / {{ Math.ceil(rows.length / pageSize) }}</span><button :disabled="(page + 1) * pageSize >= rows.length" @click="page++">다음</button></nav>
          <details><summary>제외 설정 안내</summary><p class="small muted">분석에서 제외하면 로컬 분석과 공유에서 모두 제외됩니다. 공유에서만 제외하면 로컬 분석에는 남습니다. 화면에는 가린 URL만 표시합니다.</p></details>
        </div>
      </section>
      <ThreatPanel :visits="reputationVisits" :masked-rows="report.rows" @summary="threatSummary = $event" />
    </template>
  </section>
</template>

<style scoped>
.security-panel { min-width: 0; padding-block: 22px 64px; }
.security-heading, .section-row { display: flex; align-items: center; justify-content: space-between; gap: 16px; }
.security-heading p, .section-row p { margin-top: 4px; }
.security-overview { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin: 24px 0 28px; }
.security-overview div { padding: 18px 20px; background: var(--panel); border: 1px solid var(--border); border-radius: var(--radius); box-shadow: var(--shadow); }
.security-overview dt, .local-metrics dt { color: var(--muted); font-size: 13px; }
.security-overview dd { margin: 6px 0 0; font-size: 28px; font-weight: 650; letter-spacing: -.02em; font-variant-numeric: tabular-nums; }
.local-review { padding-block: 24px; border-top: 1px solid var(--border); }
.local-details { display: grid; gap: 20px; margin-top: 24px; }
.local-metrics { display: flex; flex-wrap: wrap; gap: 24px 48px; }
.local-metrics dd { margin: 2px 0 0; font-size: 20px; }
.count-groups { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 32px; }
.counts { margin-top: 12px; }
.counts div { display: flex; justify-content: space-between; gap: 16px; padding: 8px 0; border-bottom: 1px solid var(--border); }
.counts dd { margin: 0; }
.filters, .exclusions, .pager { display: flex; flex-wrap: wrap; gap: 12px; align-items: end; }
.finding-list { display: grid; }
.finding-list li { min-width: 0; padding: 18px 0; border-bottom: 1px solid var(--border); }
.finding-heading { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 8px; }
.finding-heading span, .masked-preview { color: var(--muted); font-size: 14px; }
.masked-preview { margin: 8px 0; overflow-wrap: anywhere; }
.unavailable { padding: 16px 0; }
@media (max-width: 700px) { .security-heading, .section-row { align-items: stretch; flex-direction: column; } .security-overview { grid-template-columns: repeat(2, minmax(0, 1fr)); } .count-groups { grid-template-columns: 1fr; } }
</style>
