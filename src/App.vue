<script setup lang="ts">
import { computed, defineAsyncComponent, provide, ref, watch } from 'vue'
import { HistoryUploadPanel } from './features/history'
import { GeolocationPanel } from './features/geolocation'
import { SharePanel } from './features/share'
import { reputationKey } from './features/security'
import { useHistoryOrbit } from './app/composables/useHistoryOrbit'
import type { DayRange } from './features/analytics'
import { loopDialogFocus } from './shared/utils/dialog-focus'

type Workspace = 'explore' | 'analytics' | 'security'
type ExplorePanel = 'sites' | 'filters' | 'info'
type AnalyticsView = 'overview' | 'patterns' | 'comparison'

const OrbitGlobe = defineAsyncComponent(() => import('./features/globe').then(module => module.OrbitGlobe))
const ActivityChart = defineAsyncComponent(() => import('./features/analytics').then(module => module.ActivityChart))
const AnalysisWorkbench = defineAsyncComponent(() => import('./app/components/AnalysisWorkbench.vue'))
const {
  active, analysisExcluded, analysisVisits, allTrails, arcs, baseStats, cameraCommand, canceled,
  comparisonAnalytics, completed, consent, country, current,
  currentGeo, currentGeoDisplay, cursor, dateText, dismissError, earthPreview,
  endDate, error, excludeRecord, fileName, fileProgress, filtered, focus, followCamera,
  globeAvailable, group, hosts, hours, integrationConfiguration, jump, jumpTime, light,
  lookup, manualCamera, markers, motion, motionStatus, number, openShare, parseInfo, playing, readFile,
  progress, provider, querying, ready, reading, reset, rotate, securityReport, selected,
  selectedHosts, selectedSite, selectedVisits, shareDialog, shareExcluded, shareInput, shareOpen,
  siteFilter, source, speed, startDate, stateLabels, statistics, timeline, timeText, togglePlay,
  viewAnalytics, viewComparisonPeriod, weekdays, cancelLookup, seekCamera, selectSite,
  acceptLocation, geoOpen, locationStatus, withdrawLocation, trail, activeVoid, pastTrails,
  reputation, reputationPromptOpen, loadDemo, reputationStatus, answerReputation, cancelUpload, currentThreat,
} = useHistoryOrbit()
provide(reputationKey, reputation)
const { personalApiKey: reputationKeyInput, hasDeploymentKey: reputationDeploymentKey, apiKeySelection: reputationKeySelection } = reputation

const workspaceLabels: Record<Workspace, string> = { explore: '탐색', analytics: '분석', security: '보안' }
const analyticsLabels: Record<AnalyticsView, string> = { overview: '개요', patterns: '패턴', comparison: '기간 비교' }
const workspace = ref<Workspace>('explore')
const explorePanel = ref<ExplorePanel>('sites')
// The detail panel is docked beside the globe on wide screens and overlays it on narrow ones.
const wideLayout = () => typeof matchMedia === 'function' && matchMedia('(min-width: 1101px)').matches
const sideOpen = ref(wideLayout())
const analyticsView = ref<AnalyticsView>('overview')
const geoDialog = ref<HTMLDialogElement>()
const reputationDialog = ref<HTMLDialogElement>()
const locationButton = ref<HTMLButtonElement>()
const peakHour = computed(() => statistics.value.total
  ? hours[statistics.value.hours.indexOf(Math.max(...statistics.value.hours))] : null)

function changeWorkspace(next: Workspace) {
  if (next !== 'explore' && playing.value) playing.value = false
  workspace.value = next
}
function openPanel(panel: ExplorePanel) {
  explorePanel.value = panel
  sideOpen.value = true
}
function selectExploreSite(domain: string) {
  selectSite(domain)
  openPanel('sites')
}
function startLookup(retryFailed: boolean) {
  void lookup(retryFailed)
}
function showComparisonPeriod(period: DayRange) {
  viewComparisonPeriod(period)
  changeWorkspace('explore')
}
watch(active, value => {
  if (!value) workspace.value = 'explore'
  sideOpen.value = value && wideLayout()
})
watch(reputationPromptOpen, value => {
  if (value) reputationDialog.value?.showModal()
  else reputationDialog.value?.close()
}, { flush: 'post' })
watch(geoOpen, value => {
  if (value) geoDialog.value?.showModal()
  else geoDialog.value?.close()
}, { flush: 'post' })
</script>

<template>
  <a class="skip-link" href="#main">본문으로 이동</a>
  <div class="app-shell" :class="{ 'has-workspace': active }">
    <header class="header">
      <a class="brand" href="./" aria-label="History Orbit 처음으로"><span class="orbit-logo" aria-hidden="true">◎</span> History <strong>Orbit</strong></a>
      <nav v-if="active" class="workspace-nav" aria-label="주요 화면">
        <span class="nav-label" aria-hidden="true">작업 공간</span>
        <button :aria-current="workspace === 'explore' ? 'page' : undefined" @click="changeWorkspace('explore')"><span class="nav-icon icon-explore" aria-hidden="true" />탐색</button>
        <button :aria-current="workspace === 'analytics' ? 'page' : undefined" @click="changeWorkspace('analytics')"><span class="nav-icon icon-analytics" aria-hidden="true" />분석</button>
        <button :aria-current="workspace === 'security' ? 'page' : undefined" @click="changeWorkspace('security')"><span class="nav-icon icon-security" aria-hidden="true" />보안</button>
      </nav>
      <div class="header-actions">
        <span v-if="!active" class="local-label">브라우저 안에서만 분석</span>
        <button :aria-label="light ? '어두운 테마' : '밝은 테마'" @click="light = !light">{{ light ? '다크' : '라이트' }}</button>
        <button v-if="active" @click="reset">새 분석</button>
        <button v-if="active" class="primary" @click="openShare">결과 공유</button>
      </div>
    </header>

    <main id="main">
      <div v-if="active" class="topbar">
        <ol aria-label="현재 위치"><li>History Orbit</li><li>{{ workspaceLabels[workspace] }}</li><li v-if="workspace === 'analytics'">{{ analyticsLabels[analyticsView] }}</li></ol>
        <span class="file-chip" :title="fileName">{{ fileName }}</span>
      </div>
      <div v-if="error" class="notice error" role="alert"><span>{{ error }}</span><button @click="dismissError">닫기</button></div>
      <HistoryUploadPanel v-if="!active" :reading="reading" :file-progress="fileProgress" :earth-preview="earthPreview" @file="readFile" @demo="loadDemo()" />

      <template v-else>
        <section v-show="workspace === 'explore'" class="workspace-view explore-view" aria-labelledby="explore-title">
          <header class="workspace-heading">
            <div><h1 id="explore-title">나의 웹 궤도</h1><p class="muted small">{{ fileName }} · {{ number(statistics.total) }}회 · {{ number(statistics.uniqueSites) }}개 사이트</p></div>
            <div class="workspace-actions">
              <span class="source-tag" :class="{ mock: source === 'mock' }" role="status">{{ locationStatus }}</span>
              <span class="source-tag" :class="{ threat: reputation.counts.value.KNOWN_THREAT > 0 }" data-testid="reputation-status" role="status">{{ reputationStatus }}</span>
              <button ref="locationButton" @click="geoOpen = true">위치 설정</button>
              <button :aria-expanded="sideOpen && explorePanel === 'filters'" @click="openPanel('filters')">필터</button>
              <button :aria-expanded="sideOpen && explorePanel === 'sites'" @click="openPanel('sites')">사이트</button>
              <button aria-label="지구본 정보" :aria-expanded="sideOpen && explorePanel === 'info'" @click="openPanel('info')">정보</button>
            </div>
          </header>
          <p v-if="parseInfo?.rejected" class="compact-warning" role="status">시각을 배치할 수 없는 기록이나 처리 상한을 넘어 확인하지 못한 기록은 잘못된 이동을 피하도록 궤적에서 제외했습니다. 유효 통계는 유지됩니다.</p>

          <div class="explore-stage" :class="{ 'drawer-open': sideOpen }">
            <section class="globe-panel" aria-label="방문 궤적">
              <div class="globe-toolbar"><span>{{ ready ? '지구본' : '3D 화면 준비 중' }} · 마커 {{ markers.length }}</span><div class="camera-buttons"><button @click="followCamera = false; focus(25, 110, 2.1)">전체 지구</button><button @click="followCamera = false; focus(36.2, 127.5, 0.55)">대한민국</button><button @click="followCamera = false; rotate = !rotate">{{ rotate ? '회전 중지' : '자동 회전' }}</button></div></div>
              <div class="globe-viewport">
                <OrbitGlobe :markers="markers" :arcs="arcs" :command="cameraCommand" :playing="playing" :speed="speed" :rotate="rotate" :trail="trail" :void-point="activeVoid" :past-trails="pastTrails" @status="motionStatus" @completed="completed" @interact="manualCamera" @select="selectExploreSite" @ready="ready = true; globeAvailable = true" @unsupported="ready = true; globeAvailable = false" />
                <div v-if="!markers.length" class="globe-hint">{{ querying ? '사이트 위치를 찾고 있습니다.' : '위치 설정에서 추정 서버 위치를 표시할 수 있습니다.' }}</div>
                <div class="current-visit">
                <span class="current-label">현재 방문</span><strong data-testid="current-domain">{{ current?.domain ?? '선택 기간의 기록 없음' }}</strong>
                <time v-if="current">{{ timeText(current.timestamp) }} UTC</time>
                <button v-if="currentGeoDisplay" class="location-summary" :title="currentGeoDisplay.detail" @click="openPanel('info')">{{ currentGeoDisplay.label }}<span v-if="currentGeo?.country"> · {{ currentGeo.country }}</span></button>
                <span v-else-if="current" class="small warning">{{ activeVoid && playing ? '위치 미확인 · 보이드로 이동' : '위치 미확인' }}</span>
                <span v-if="group && group.count > 1" class="small muted">연속 {{ number(group.count) }}회</span>
                <span v-if="currentThreat" class="threat-badge" data-testid="current-threat" role="status">⚠ {{ currentThreat === 'url' ? '알려진 위협 정보 일치' : '위협 정보가 있는 사이트' }}</span>
                </div>
              </div>
              <div class="timeline">
                <div class="motion-status" :data-motion-state="motion?.state ?? 'IDLE'" :data-motion-kind="motion?.kind" :data-motion-progress="motion?.progress" :data-path-progress="motion?.pathProgress" :data-flight-elapsed="motion?.flightElapsed" :data-flight-duration="motion?.flightDuration" :data-dwell-elapsed="motion?.dwellElapsed" :data-dwell-duration="motion?.dwellDuration" :data-motion-command="motion?.key" :data-motion-located="motion?.located">
                  <span class="small">{{ stateLabels[motion?.state ?? 'IDLE'] }}<template v-if="motion?.kind === 'sequence' && motion.state !== 'MANUAL'"> · {{ motion.distanceKm.toFixed(0) }} km</template></span>
                  <progress aria-label="카메라 모션 진행률" max="1" :value="motion?.activeState === 'DWELLING' ? motion.dwellElapsed / motion.dwellDuration : motion?.progress ?? 0" />
                </div>
                <div class="playback-row"><button class="primary play-button" :disabled="!timeline.length || !ready || !globeAvailable" :aria-label="playing ? '일시정지' : '재생'" @click="togglePlay">{{ playing ? 'Ⅱ 일시정지' : '▶ 재생' }}</button><label>속도<select v-model.number="speed" aria-label="재생 속도"><option :value="0.5">0.5×</option><option :value="1">1×</option><option :value="2">2×</option><option :value="4">4×</option><option :value="8">8×</option><option :value="16">16×</option><option :value="32">32×</option><option :value="64">64×</option></select></label><label class="check"><input v-model="allTrails" type="checkbox"> 전체 궤적</label><span class="playback-count">{{ timeline.length ? cursor + 1 : 0 }} / {{ timeline.length }}</span></div>
                <input v-model.number="cursor" aria-label="방문 타임라인" type="range" min="0" :max="Math.max(0, timeline.length - 1)" :disabled="!timeline.length" @input="seekCamera">
                <div class="timeline-ends"><span>{{ dateText(filtered[0]?.timestamp) }}</span><span>{{ dateText(filtered[filtered.length - 1]?.timestamp) }}</span></div>
                <details class="playback-more"><summary>시점 이동과 재생 정보</summary><div class="time-jump"><label>시점 이동 (UTC)<input v-model="jumpTime" aria-label="이동 시점" type="datetime-local"></label><button :disabled="!jumpTime" @click="jump">이동</button></div><p class="small muted">재생 속도는 이동과 관찰에 모두 적용됩니다. 원본 방문 순서와 시각은 바뀌지 않습니다.</p></details>
                <p v-if="!followCamera" class="small muted">수동 카메라 · 재생 또는 시점 이동 시 추적 재개</p>
              </div>
            </section>

            <aside v-show="sideOpen" class="explore-drawer" aria-label="탐색 상세">
              <div class="drawer-heading"><h2>{{ explorePanel === 'sites' ? '사이트' : explorePanel === 'filters' ? '필터' : '지구본 정보' }}</h2><button aria-label="탐색 상세 닫기" @click="sideOpen = false">닫기</button></div>
              <div v-show="explorePanel === 'filters'" class="drawer-content">
                <p class="small muted">{{ dateText(statistics.total ? statistics.start : undefined) }} — {{ dateText(statistics.total ? statistics.end : undefined) }} UTC</p>
                <div class="drawer-filters"><label>시작일<input v-model="startDate" aria-label="시작일" type="date"></label><label>종료일<input v-model="endDate" aria-label="종료일" type="date" :min="startDate"></label><label>국가<select v-model="country" aria-label="국가 필터"><option value="">전체 국가</option><option v-for="item in baseStats.countries" :key="item.label" :value="item.label">{{ item.label }}</option></select></label><label>사이트<input v-model="siteFilter" aria-label="사이트 필터" placeholder="등록 도메인" maxlength="253"></label><button @click="startDate = ''; endDate = ''; country = ''; siteFilter = ''">필터 초기화</button></div>
              </div>
              <div v-show="explorePanel === 'sites'" class="drawer-content">
                <ol class="ranking-list"><li v-for="(site, index) in statistics.sites.slice(0, 10)" :key="site.domain"><button class="rank-button" :class="{ selected: selected === site.domain }" :aria-pressed="selected === site.domain" @click="selectSite(site.domain)"><span class="rank-number">{{ String(index + 1).padStart(2, '0') }}</span><span class="rank-content"><span class="rank-title">{{ site.domain }}</span><span class="rank-track"><span :style="{ width: `${site.share * 100}%` }" /></span></span><span class="rank-count">{{ number(site.count) }}<small>{{ (site.share * 100).toFixed(1) }}%</small></span></button></li></ol>
                <section v-if="selectedSite" class="site-detail" aria-live="polite"><h3>{{ selectedSite.domain }}</h3><p>{{ selectedSite.count }}회 · {{ selectedSite.hostnames.length }} hostname</p><ul class="location-list"><li v-for="host in selectedHosts" :key="host.hostname"><strong>{{ host.hostname }}</strong><span v-for="(loc, index) in host.locations" :key="index" :data-location-precision="loc.display.precision">{{ loc.display.label }}<small>{{ loc.display.detail }}</small><small v-if="loc.organization">{{ loc.organization }}</small></span><small v-if="host.error">{{ host.error }}</small></li></ul><details><summary>방문 시각 {{ selectedVisits.length }}건</summary><ul class="visit-times"><li v-for="visit in selectedVisits.slice(0, 50)" :key="visit.id + visit.order">{{ timeText(visit.timestamp) }} UTC</li></ul></details></section>
              </div>
              <div v-show="explorePanel === 'info'" class="drawer-content detail-copy"><p>표시 위치는 방문 당시 서버가 아닌 현재 DNS와 GeoIP의 추정입니다.</p><p>Google DNS에는 hostname, GeoJS에는 조회한 공용 IP가 전송됩니다. CDN·클라우드·Anycast 때문에 여러 위치가 반환될 수 있습니다.</p><p>궤적은 방문 순서의 시각적 연결이며 실제 패킷 경로가 아닙니다. 동일 좌표의 사이트는 하나의 마커로 집계합니다.</p><p v-if="progress.completed">위치 조회 {{ progress.completed }}/{{ progress.total }} · 성공 {{ progress.resolved }} · 실패 {{ progress.failed }}</p><button @click="geoOpen = true">위치 동의 및 공급자 설정</button></div>
            </aside>
          </div>
        </section>

        <section v-show="workspace === 'analytics'" class="workspace-view analytics-view" aria-labelledby="analytics-title">
          <header class="workspace-heading"><h1 id="analytics-title">분석</h1><div class="subnav" role="tablist" aria-label="분석 보기"><button role="tab" :aria-selected="analyticsView === 'overview'" @click="analyticsView = 'overview'">개요</button><button role="tab" :aria-selected="analyticsView === 'patterns'" @click="analyticsView = 'patterns'">패턴</button><button role="tab" :aria-selected="analyticsView === 'comparison'" @click="analyticsView = 'comparison'">기간 비교</button></div></header>
          <details class="analysis-filters"><summary>분석 필터 <span class="small muted">기간 · 국가 · 사이트</span></summary>
          <div class="filter-bar"><span class="small muted">{{ dateText(statistics.total ? statistics.start : undefined) }} — {{ dateText(statistics.total ? statistics.end : undefined) }} · UTC</span><div class="filters"><label>시작일<input v-model="startDate" aria-label="시작일" type="date"></label><label>종료일<input v-model="endDate" aria-label="종료일" type="date" :min="startDate"></label><label>국가<select v-model="country" aria-label="국가 필터"><option value="">전체 국가</option><option v-for="item in baseStats.countries" :key="item.label" :value="item.label">{{ item.label }}</option></select></label><label>사이트<input v-model="siteFilter" aria-label="사이트 필터" placeholder="등록 도메인" maxlength="253"></label><button @click="startDate = ''; endDate = ''; country = ''; siteFilter = ''">초기화</button></div></div>
          </details>
          <dl v-show="analyticsView === 'overview'" class="metrics" aria-label="방문 통계"><div><dt>방문 이벤트</dt><dd data-testid="total-visits">{{ number(statistics.total) }}<small>회</small></dd></div><div><dt>고유 사이트</dt><dd data-testid="unique-sites">{{ number(statistics.uniqueSites) }}<small>개</small></dd></div><div><dt>위치 확인 사이트</dt><dd>{{ number(statistics.locatedSites) }}<small>개</small></dd></div><div><dt>위치 확인률</dt><dd>{{ (statistics.locationRate * 100).toFixed(0) }}<small>%</small></dd></div></dl>
          <div v-show="analyticsView === 'overview'" class="analytics-overview">
            <section aria-labelledby="top-sites-title"><h2 id="top-sites-title">주요 사이트</h2>
              <ol class="ranking-list"><li v-for="(site, index) in statistics.sites.slice(0, 5)" :key="site.domain"><button class="rank-button" @click="selectExploreSite(site.domain); changeWorkspace('explore')"><span class="rank-number">{{ String(index + 1).padStart(2, '0') }}</span><span class="rank-content"><span class="rank-title">{{ site.domain }}</span><span class="rank-track"><span :style="{ width: `${site.share * 100}%` }" /></span></span><span class="rank-count">{{ number(site.count) }}</span></button></li></ol>
              <p v-if="!statistics.sites.length" class="muted">선택한 조건에 방문 기록이 없습니다.</p>
              <details v-if="statistics.sites.length > 5" class="ranking-more"><summary>사이트 순위 더 보기</summary><ol class="ranking-list" start="6"><li v-for="(site, index) in statistics.sites.slice(5)" :key="site.domain"><button class="rank-button" @click="selectExploreSite(site.domain); changeWorkspace('explore')"><span class="rank-number">{{ String(index + 6).padStart(2, '0') }}</span><span class="rank-content rank-title">{{ site.domain }}</span><span class="rank-count">{{ number(site.count) }}</span></button></li></ol></details>
            </section>
            <section aria-labelledby="activity-summary-title"><h2 id="activity-summary-title">활동 요약</h2><p class="small muted">{{ peakHour ? `가장 많은 방문: ${peakHour} UTC` : '선택한 조건에 방문 기록이 없습니다.' }}</p><ActivityChart :labels="hours" :values="statistics.hours" label="시간대별 방문 요약" /></section>
            <details class="overview-countries"><summary>국가 분포</summary><ul class="distribution"><li v-for="item in baseStats.countries" :key="item.label"><button @click="country = country === item.label ? '' : item.label">{{ item.label }}<strong>{{ item.count }}개</strong></button></li></ul><p v-if="!baseStats.countries.length" class="muted">확인된 위치가 없습니다.</p></details>
          </div>
          <div v-show="analyticsView === 'patterns'" class="activity-section"><div><h2>요일별 방문</h2><ActivityChart :labels="weekdays" :values="statistics.weekdays" label="요일별 방문 횟수" /></div><div><h2>시간대별 방문</h2><ActivityChart :labels="hours" :values="statistics.hours" label="시간대별 방문 횟수" /></div><details class="korea-section"><summary>한국 지역</summary><ul class="distribution"><li v-for="item in statistics.koreanRegions" :key="item.label"><span>{{ item.label }}</span><strong>{{ item.count }}개</strong></li></ul><p v-if="!statistics.koreanRegions.length" class="muted">확인된 지역이 없습니다.</p></details></div>
          <AnalysisWorkbench v-show="analyticsView !== 'overview'" :mode="analyticsView === 'patterns' ? 'activity' : 'comparison'" :comparison-visits="comparisonAnalytics" :view-visits="viewAnalytics" :hosts="hosts" :security="securityReport" :reputation-visits="analysisVisits" :analysis-excluded-orders="[...analysisExcluded]" :share-excluded-orders="[...shareExcluded]" @configuration-change="integrationConfiguration = $event" @view-period="showComparisonPeriod" @exclusion-change="excludeRecord" @share-request="openShare" />
        </section>
        <section v-show="workspace === 'security'" class="workspace-view security-view">
          <AnalysisWorkbench mode="security" :comparison-visits="comparisonAnalytics" :view-visits="viewAnalytics" :hosts="hosts" :security="securityReport" :reputation-visits="analysisVisits" :analysis-excluded-orders="[...analysisExcluded]" :share-excluded-orders="[...shareExcluded]" @configuration-change="integrationConfiguration = $event" @view-period="showComparisonPeriod" @exclusion-change="excludeRecord" @share-request="openShare" />
        </section>
      </template>
    </main>
    <footer v-if="!active" class="page-footer"><span>HISTORY ORBIT</span><span>내 기록은 내 기기에. 내 궤도는 내 선택으로.</span></footer>
  </div>

  <dialog ref="reputationDialog" class="consent-dialog" aria-labelledby="upload-reputation-title" @keydown="loopDialogFocus" @close="cancelUpload">
    <div class="dialog-title"><h2 id="upload-reputation-title">Google 위험 검사</h2><button aria-label="업로드 취소" @click="cancelUpload">닫기</button></div>
    <p>방문기록을 불러오면서 알려진 위협 사이트를 함께 확인할까요? 위협으로 확인된 사이트는 재생 중 지구본에 빨간색으로 표시됩니다.</p>
    <p class="small muted">URL에서 계산한 해시 일부(SHA-256 접두사 4바이트)만 Google에 전송합니다. Google은 요청 IP, API 키와 웹 원점도 볼 수 있습니다.</p>
    <details><summary>자세히 보기</summary><div class="detail-copy">
      <p>접두사만으로 URL 후보가 좁혀질 수 있습니다. 검사 결과는 사이트의 안전이나 악성 여부를 보증하지 않으며 비상업적 이용 조건, 요청량 제한과 캐시 정책이 적용됩니다.</p>
      <p>건너뛰어도 나중에 보안 화면에서 검사할 수 있습니다. 동의는 새로고침하면 해제됩니다. <a href="https://developers.google.com/safe-browsing/v4/advisory" target="_blank" rel="noopener noreferrer">Advisory provided by Google</a></p>
    </div></details>
    <label v-if="!reputationDeploymentKey && reputationPromptOpen" class="key-field">개인 Safe Browsing API 키<input v-model="reputationKeyInput" type="password" autocomplete="off" spellcheck="false" maxlength="256"></label>
    <div class="dialog-actions"><button @click="answerReputation(false)">검사 없이 계속</button><button class="primary" :disabled="reputationKeySelection.source === 'missing'" @click="answerReputation(true)">동의하고 시작</button></div>
  </dialog>

  <dialog ref="geoDialog" class="consent-dialog" aria-labelledby="geo-consent-title" @keydown="loopDialogFocus" @close="geoOpen = false; locationButton?.focus()">
    <div class="dialog-title"><h2 id="geo-consent-title">사이트 위치 표시</h2><button aria-label="위치 안내 닫기" @click="geoOpen = false">닫기</button></div>
    <p>방문 사이트의 추정 서버 위치를 찾기 위해 외부 서비스를 사용합니다.</p>
    <p class="small muted">사이트 주소(hostname)는 Google DNS로, 조회한 공용 IP는 GeoJS로 전송됩니다.</p>
    <details><summary>자세히 보기</summary><div class="detail-copy"><p>Google DNS에 hostname이, GeoJS에 조회한 공용 IP가 전송됩니다. 외부 제공자는 요청자의 IP 등 네트워크 정보를 볼 수 있습니다.</p><p>표시 결과는 방문 당시 실제 서버 위치가 아닌 현재 추정 위치입니다. 동의하지 않아도 위치가 필요 없는 분석과 보안 기능을 사용할 수 있습니다.</p></div></details>
    <GeolocationPanel v-model:provider="provider" :consent="consent" :querying="querying" :progress="progress" :canceled="canceled" @accept="acceptLocation" @later="geoOpen = false" @withdraw="withdrawLocation" @lookup="startLookup" @cancel="cancelLookup" />
    <p v-if="consent" class="small muted">동의는 새 분석에도 유지되며 새로고침하면 해제됩니다. 위치 조회 동의는 Google 위험 검사 동의와 별개입니다.</p>
  </dialog>

  <dialog ref="shareDialog" class="share-dialog" aria-labelledby="share-title" @keydown="loopDialogFocus" @close="shareOpen = false">
    <SharePanel :input="shareInput" @close="shareDialog?.close()" />
  </dialog>
</template>
