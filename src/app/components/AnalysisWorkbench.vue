<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { HostLocation, Visit } from '../../shared/types'
import {
  ActivityInsightsPanel, ComparisonPanel, computeActivity, computeComparison,
  resolveComparisonPeriods,
} from '../../features/analytics'
import type { AnalyticsVisit, ComparisonPeriods, ComparisonSelection, DayRange } from '../../features/analytics'
import { SecurityPanel } from '../../features/security'
import type { ExclusionChange, SecurityReport } from '../../features/security'

const props = defineProps<{
  mode: 'comparison' | 'activity' | 'security'
  comparisonVisits: readonly AnalyticsVisit[]
  viewVisits: readonly AnalyticsVisit[]
  hosts: readonly HostLocation[]
  security: SecurityReport | null
  reputationVisits: readonly Visit[]
  analysisExcludedOrders: readonly number[]
  shareExcludedOrders: readonly number[]
}>()
const emit = defineEmits<{
  'configuration-change': [configuration: { periods: ComparisonPeriods | null; sessionGapMinutes: number }]
  'view-period': [period: DayRange]
  'exclusion-change': [change: ExclusionChange]
  'share-request': []
}>()
const selection = ref<ComparisonSelection>({ kind: 'days', days: 7 })
const gap = ref(30)
const resolved = computed(() => resolveComparisonPeriods(props.comparisonVisits, selection.value))
const comparison = computed(() => resolved.value.ok
  ? computeComparison(props.comparisonVisits, props.hosts, resolved.value.periods) : null)
const activity = computed(() => computeActivity(props.viewVisits, { sessionGapMinutes: gap.value }))
watch([resolved, gap, () => props.mode], () => {
  if (props.mode === 'security') return
  emit('configuration-change', {
    periods: resolved.value.ok ? resolved.value.periods : null, sessionGapMinutes: gap.value,
  })
}, { immediate: true })
</script>

<template>
  <section class="analysis-workbench" aria-label="상세 워크스페이스">
    <div v-if="mode !== 'security'" v-show="mode === 'comparison'" role="tabpanel" aria-label="기간 비교">
      <ComparisonPanel :report="comparison" :selection="selection" :unavailable-reason="resolved.ok ? undefined : '선택 범위에 비교할 기록이 없거나 날짜가 올바르지 않습니다.'" @selection-change="selection = $event" @view-period="emit('view-period', $event)" />
    </div>
    <div v-if="mode !== 'security'" v-show="mode === 'activity'" role="tabpanel" aria-label="활동 패턴">
      <ActivityInsightsPanel :report="activity" :session-gap-minutes="gap" @session-gap-change="gap = $event" />
    </div>
    <div v-if="mode === 'security'" role="tabpanel" aria-label="보안 점검">
      <SecurityPanel :report="security" :reputation-visits="reputationVisits" :analysis-excluded-orders="analysisExcludedOrders" :share-excluded-orders="shareExcludedOrders" @exclusion-change="emit('exclusion-change', $event)" @share-request="emit('share-request')" />
    </div>
  </section>
</template>

<style scoped>
.analysis-workbench { min-inline-size: 0; }
[role="tabpanel"] { min-inline-size: 0; }
</style>
