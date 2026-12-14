<script setup lang="ts">
import { computed, ref } from 'vue'
import { ActivityChart, computeStatistics } from '../../features/analytics'
import { createMockHosts } from '../../features/geolocation'
import { createDemoHistory, parseHistory } from '../../features/history'

type ChartMode = 'hours' | 'weekdays'

const visits = parseHistory(createDemoHistory()).visits
const statistics = computeStatistics(visits, createMockHosts(visits))
const mode = ref<ChartMode>('hours')
const weekdayLabels = ['일', '월', '화', '수', '목', '금', '토']
const hourLabels = Array.from({ length: 24 }, (_, hour) => `${hour}시`)
const labels = computed(() => mode.value === 'hours' ? hourLabels : weekdayLabels)
const values = computed(() => mode.value === 'hours' ? statistics.hours : statistics.weekdays)
const chartLabel = computed(() => mode.value === 'hours' ? '합성 데이터의 시간대별 방문 횟수' : '합성 데이터의 요일별 방문 횟수')
</script>

<template>
  <div class="demo-analytics" data-testid="presentation-analytics">
    <header>
      <div>
        <span class="eyebrow">LIVE COMPONENT · ECHARTS</span>
        <h3>패턴을 직접 바꿔 보세요.</h3>
      </div>
      <div class="demo-analytics__tabs" role="tablist" aria-label="분석 차트">
        <button type="button" role="tab" :aria-selected="mode === 'hours'" @click="mode = 'hours'">시간대</button>
        <button type="button" role="tab" :aria-selected="mode === 'weekdays'" @click="mode = 'weekdays'">요일</button>
      </div>
    </header>
    <ActivityChart :labels="labels" :values="values" :label="chartLabel" />
    <div class="demo-analytics__summary">
      <span><strong>{{ statistics.total }}</strong> 합성 방문 이벤트</span>
      <span><strong>{{ statistics.uniqueSites }}</strong> 고유 사이트</span>
      <span><strong>{{ statistics.locatedSites }}</strong> 위치 확인 사이트</span>
    </div>
    <ol class="demo-analytics__ranking" aria-label="합성 데이터 주요 사이트">
      <li v-for="(site, index) in statistics.sites.slice(0, 5)" :key="site.domain">
        <span>{{ String(index + 1).padStart(2, '0') }} · {{ site.domain }}</span>
        <span>{{ site.count }}회</span>
        <i :style="{ width: `${site.share * 100}%` }" />
      </li>
    </ol>
  </div>
</template>
