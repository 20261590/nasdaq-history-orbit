<script setup lang="ts">
import { computed, ref, shallowRef } from 'vue'
import { computeStatistics } from '../../features/analytics'
import { createMockHosts } from '../../features/geolocation'
import { makeArcs, makeMarkers, OrbitGlobe } from '../../features/globe'
import type { CameraCommand } from '../../features/globe'
import { createDemoHistory, parseHistory } from '../../features/history'

const visits = parseHistory(createDemoHistory()).visits
const hosts = createMockHosts(visits)
const statistics = computeStatistics(visits, hosts)
const selected = ref('')
const rotating = ref(!matchMedia('(prefers-reduced-motion: reduce)').matches)
const ready = ref(false)
const globeAvailable = ref(true)
const command = shallowRef<CameraCommand>({
  key: 0,
  kind: 'view',
  explicit: true,
  target: { lat: 25, lng: 110, distance: 2.1 },
})
const markers = computed(() => makeMarkers(hosts, statistics.sites, selected.value))
const arcs = makeArcs(visits, hosts).slice(0, 400)

function focus(lat: number, lng: number, distance: number): void {
  rotating.value = false
  command.value = {
    key: command.value.key + 1,
    kind: 'view',
    explicit: true,
    target: { lat, lng, distance },
  }
}

function selectDomain(domain: string): void {
  selected.value = domain
  const marker = markers.value.find(item => item.domains.includes(domain))
  if (marker) focus(marker.lat, marker.lng, 0.65)
}
</script>

<template>
  <div class="presentation-globe" data-testid="presentation-globe">
    <div class="presentation-globe__topline">
      <span><i /> SYNTHETIC DATA · {{ statistics.total.toLocaleString() }} EVENTS</span>
      <span>{{ markers.length }} LOCATIONS · {{ arcs.length }} PATHS</span>
    </div>
    <div class="presentation-globe__stage">
      <OrbitGlobe
        :markers="markers"
        :arcs="arcs"
        :command="command"
        :playing="false"
        :speed="1"
        :rotate="rotating"
        @ready="ready = true"
        @unsupported="ready = true; globeAvailable = false"
        @interact="rotating = false"
        @select="selectDomain"
      />
      <p v-if="!ready" class="presentation-globe__loading">실제 3D 지구본을 준비하는 중</p>
      <p v-else-if="!globeAvailable" class="presentation-globe__loading">이 환경에서는 정적 설명으로 계속합니다.</p>
      <p v-if="selected" class="presentation-globe__selection" aria-live="polite">선택 · {{ selected }}</p>
    </div>
    <div class="presentation-globe__controls" aria-label="지구본 시점">
      <button type="button" @click="focus(25, 110, 2.1)">전체 궤도</button>
      <button type="button" @click="focus(36.2, 127.5, 0.55)">대한민국</button>
      <button type="button" :aria-pressed="rotating" @click="rotating = !rotating">{{ rotating ? '회전 정지' : '회전 시작' }}</button>
    </div>
    <p class="presentation-globe__note">프로젝트의 Three.js 컴포넌트와 파싱·위치·마커 알고리즘을 그대로 사용합니다. 좌표는 발표용 합성 MOCK입니다.</p>
  </div>
</template>
