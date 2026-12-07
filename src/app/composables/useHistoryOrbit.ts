import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, watch } from 'vue'
import type { GeoLocation, HostLocation, LookupProgress, ParseResult, Visit } from '../../shared/types'
import { createDemoHistory, filterVisits, parseHistory, sampleTimeline } from '../../features/history'
import { LocationEngine, createMockHosts, describeLocation } from '../../features/geolocation'
import { computeStatistics } from '../../features/analytics'
import { makeArcs, makeMarkers, playbackGroup, voidPoint } from '../../features/globe'
import type { CameraCommand, MotionState, MotionStatus, PlaybackGroup, TrailLeg, VoidPoint } from '../../features/globe'
import { useExclusions, useReputation } from '../../features/security'
import type { ExclusionChange } from '../../features/security'
import { buildShareInput } from '../adapters/share-input'
import type { ComparisonPeriods, DayRange } from '../../features/analytics'

export function useHistoryOrbit() {
  const earthPreview = `${import.meta.env.BASE_URL}earth-preview.webp`
  const visits = shallowRef<readonly Visit[]>([])
  const { analysisVisits, analysisExcluded, shareExcluded, report: securityReport, change: changeExclusion, shareAllowed } = useExclusions(visits)
  const reputation = useReputation(analysisVisits, computed(() => securityReport.value.rows))
  const { threatOrders, threatDomains } = reputation
  // A chosen file, or the demo, waits here until the Google check consent prompt is answered.
  const pendingFile = shallowRef<File | 'demo'>()
  const reputationPromptOpen = ref(false)
  const hosts = shallowRef<readonly HostLocation[]>([])
  const parseInfo = shallowRef<ParseResult>()
  const error = ref('')
  const fileName = ref('')
  const reading = ref(false)
  const fileProgress = ref(0)
  const dragging = ref(false)
  const consent = ref(false)
  const geoOpen = ref(false)
  const provider = ref<'live' | 'mock'>('live')
  const source = ref<'live' | 'mock'>('live')
  const querying = ref(false)
  const progress = ref<LookupProgress>({ total: 0, completed: 0, resolved: 0, failed: 0 })
  const canceled = ref(false)
  const startDate = ref('')
  const endDate = ref('')
  const country = ref('')
  const siteFilter = ref('')
  const selected = ref('')
  const cursor = ref(0)
  const playing = ref(false)
  const followCamera = ref(true)
  const motion = shallowRef<MotionStatus>()
  const finished = ref(false)
  const globeAvailable = ref(true)
  const group = shallowRef<PlaybackGroup>()
  const playbackLocation = shallowRef<GeoLocation>()
  // Playback stops: a known location on the surface, or the void for visits with no location.
  type Stop = VoidPoint & { readonly void: boolean; readonly threat?: boolean }
  const previousStop = shallowRef<Stop>()
  const currentStop = shallowRef<Stop>()
  // Recently flown legs, newest first, kept so the route fades out behind the camera.
  const pastTrails = shallowRef<readonly TrailLeg[]>([])
  const TRAIL_HISTORY = 4
  const speed = ref(2)
  const allTrails = ref(false)
  const rotate = ref(false)
  const ready = ref(false)
  const light = ref(false)
  const jumpTime = ref('')
  const shareDialog = ref<HTMLDialogElement>()
  const shareOpen = ref(false)
  const integrationConfiguration = shallowRef<{ periods: ComparisonPeriods | null; sessionGapMinutes: number }>({ periods: null, sessionGapMinutes: 30 })
  const cameraCommand = shallowRef<CameraCommand>({ key: 0, kind: 'view', explicit: true, target: { lat: 25, lng: 110, distance: 2.1 } })
  let engine = new LocationEngine()
  let abort: AbortController | undefined
  let generation = 0
  const active = computed(() => visits.value.length > 0)
  const locationStatus = computed(() => {
    if (source.value === 'mock') return '예시 위치'
    if (querying.value) return '위치 조회 중'
    if (progress.value.completed && !progress.value.resolved) return '위치 조회 실패'
    if (progress.value.completed) return `위치 확인 ${progress.value.resolved}/${progress.value.total}`
    return '위치 미조회'
  })
  const periodVisits = computed(() => filterVisits(analysisVisits.value,
    startDate.value ? Date.parse(`${startDate.value}T00:00:00Z`) : undefined,
    endDate.value ? Date.parse(`${endDate.value}T23:59:59.999Z`) : undefined))
  const baseStats = computed(() => computeStatistics(periodVisits.value, hosts.value))
  const allowedHosts = computed(() => new Set(hosts.value.filter(host => !country.value || host.locations.some(location => location.country === country.value)).map(host => host.hostname)))
  const comparisonVisits = computed(() => analysisVisits.value.filter(visit =>
    (!country.value || allowedHosts.value.has(visit.hostname))
    && (!siteFilter.value.trim() || visit.domain === siteFilter.value.trim().toLowerCase())))
  const filtered = computed(() => periodVisits.value.filter(visit =>
    (!country.value || allowedHosts.value.has(visit.hostname))
    && (!siteFilter.value.trim() || visit.domain === siteFilter.value.trim().toLowerCase())))
  const comparisonAnalytics = computed(() => comparisonVisits.value.map(({ order, hostname, domain, timestamp }) => ({ order, hostname, domain, timestamp })))
  const viewAnalytics = computed(() => filtered.value.map(({ order, hostname, domain, timestamp }) => ({ order, hostname, domain, timestamp })))
  const statistics = computed(() => computeStatistics(filtered.value, hosts.value))
  const timeline = computed(() => sampleTimeline(filtered.value, 800))
  const current = computed(() => group.value?.representative ?? timeline.value[cursor.value])
  const currentGeo = computed(() => cameraCommand.value.kind === 'sequence'
    ? playbackLocation.value : hosts.value.find(host => host.hostname === current.value?.hostname)?.locations[0])
  const currentGeoDisplay = computed(() => currentGeo.value ? describeLocation(currentGeo.value) : undefined)
  // 'url': this exact visit matched; 'site': another URL on the same site matched.
  const currentThreat = computed<'url' | 'site' | undefined>(() => !current.value ? undefined
    : threatOrders.value.has(current.value.order) ? 'url'
      : threatDomains.value.has(current.value.domain) ? 'site' : undefined)
  const reputationStatus = computed(() => {
    const { state, consent, counts } = reputation
    if (!consent.value) return '위험 검사 안 함'
    if (state.value.running) return `위험 검사 중 ${state.value.completed}/${reputation.targets.value.length}`
    if (counts.value.KNOWN_THREAT) return `위협 ${counts.value.KNOWN_THREAT}건`
    if (state.value.completed) return '알려진 위협 없음'
    return state.value.failed ? '위험 검사 실패' : '위험 검사 대기'
  })
  const stateLabels: Readonly<Record<MotionState, string>> = {
    IDLE: '대기', ACCELERATING: '가속', CRUISING: '순항', DECELERATING: '감속',
    DWELLING: '목적지 관찰', PAUSED: '일시정지', MANUAL: '수동 조작',
  }
  const selectedSite = computed(() => statistics.value.sites.find(site => site.domain === selected.value))
  const selectedHosts = computed(() => hosts.value.filter(host => selectedSite.value?.hostnames.includes(host.hostname))
    .map(host => ({ ...host, locations: host.locations.map(location => ({ ...location, display: describeLocation(location) })) })))
  const selectedVisits = computed(() => filtered.value.filter(visit => visit.domain === selected.value))
  const markers = computed(() => makeMarkers(hosts.value, statistics.value.sites, selected.value || current.value?.domain || '', threatDomains.value))
  const completeArcs = computed(() => {
    const arcs = makeArcs(filtered.value, hosts.value)
    const step = Math.max(1, Math.ceil(arcs.length / 400))
    return arcs.filter((_, index) => index % step === 0)
  })
  // While playing, the leg being flown is drawn by the globe in step with the camera instead of a preview arc.
  const arcs = computed(() => allTrails.value ? completeArcs.value
    : playing.value ? [] : makeArcs(timeline.value.slice(cursor.value, cursor.value + 2), hosts.value))
  const trail = computed<TrailLeg | undefined>(() => {
    const from = previousStop.value
    const to = currentStop.value
    if (!from || !to || (from.lat === to.lat && from.lng === to.lng && from.alt === to.alt)) return undefined
    return {
      startLat: from.lat, startLng: from.lng, startAlt: from.alt,
      endLat: to.lat, endLng: to.lng, endAlt: to.alt, void: from.void || to.void,
      ...(to.threat ? { threat: true } : {}),
    }
  })
  // The void stays visible while flying into it and while leaving it.
  const activeVoid = computed<VoidPoint | undefined>(() =>
    currentStop.value?.void ? currentStop.value : previousStop.value?.void ? previousStop.value : undefined)
  const locationOf = (visit: Visit | undefined) =>
    visit ? hosts.value.find(host => host.hostname === visit.hostname)?.locations[0] : undefined
  function knownLocationNear(from: number, step: 1 | -1): GeoLocation | undefined {
    for (let index = from; index >= 0 && index < timeline.value.length; index += step) {
      const found = locationOf(timeline.value[index])
      if (found) return found
    }
    return undefined
  }
  const shareInput = computed(() => shareOpen.value && active.value ? buildShareInput(shareAllowed(filtered.value), hosts.value, {
    source: source.value, comparisonVisits: shareAllowed(comparisonVisits.value),
    periods: integrationConfiguration.value.periods,
    sessionGapMinutes: integrationConfiguration.value.sessionGapMinutes,
    analysisExcludedCount: analysisExcluded.value.size,
    shareExcludedCount: filtered.value.length - shareAllowed(filtered.value).length,
  }) : null)
  const dateText = (time: number | undefined) => time === undefined ? '—' : new Date(time).toISOString().split('T')[0]
  const timeText = (time: number) => new Date(time).toLocaleString('ko-KR', { timeZone: 'UTC', hour12: false })
  const number = (value: number) => value.toLocaleString('ko-KR')
  const weekdays = ['일', '월', '화', '수', '목', '금', '토']
  const hours = Array.from({ length: 24 }, (_, index) => `${index}시`)

  function dismissError() {
    error.value = ''
    history.replaceState(null, '', location.pathname)
  }
  function focus(lat: number, lng: number, distance = 1.7) {
    playing.value = false
    followCamera.value = false
    cameraCommand.value = { key: cameraCommand.value.key + 1, kind: 'view', explicit: true, target: { lat, lng, distance } }
  }
  function selectVisit(index: number, explicit: boolean, reuseGroup = false) {
    const selectedGroup = reuseGroup ? group.value : playbackGroup(filtered.value, timeline.value, index)
    if (!selectedGroup) { playing.value = false; return }
    group.value = selectedGroup
    cursor.value = selectedGroup.sampleEnd
    const location = locationOf(selectedGroup.representative)
    const threat = threatDomains.value.has(selectedGroup.representative.domain)
    let stop: Stop | undefined
    if (location) stop = { lat: location.latitude, lng: location.longitude, alt: 0, void: false, threat }
    else {
      // No location: head for the void between the nearest known places before and after.
      const point = voidPoint(knownLocationNear(index - 1, -1), knownLocationNear(selectedGroup.sampleEnd + 1, 1))
      if (point) stop = { ...point, void: true, threat }
    }
    const flown = trail.value
    pastTrails.value = explicit ? [] : flown ? [flown, ...pastTrails.value].slice(0, TRAIL_HISTORY) : pastTrails.value
    previousStop.value = explicit ? undefined : currentStop.value
    currentStop.value = stop
    playbackLocation.value = location
    cameraCommand.value = {
      key: cameraCommand.value.key + 1, kind: 'sequence', explicit,
      // Above 16x the camera watches from afar instead of zooming into every stop.
      ...(stop ? { target: { lat: stop.lat, lng: stop.lng, distance: speed.value >= 16 ? 1.8 : stop.void ? 1.1 : 0.4 } } : {}),
    }
  }
  function cancelPlayback() {
    playing.value = false
    finished.value = false
    followCamera.value = true
    group.value = undefined
    previousStop.value = undefined
    currentStop.value = undefined
    pastTrails.value = []
    cameraCommand.value = { key: cameraCommand.value.key + 1, kind: 'cancel', explicit: true }
  }
  function motionStatus(status: MotionStatus) {
    if (status.key === cameraCommand.value.key) motion.value = status
  }
  function completed(key: number) {
    if (!playing.value || key !== cameraCommand.value.key || cameraCommand.value.kind !== 'sequence') return
    if (cursor.value >= timeline.value.length - 1) { playing.value = false; finished.value = true; return }
    selectVisit(cursor.value + 1, false)
  }
  function manualCamera() {
    playing.value = false
    followCamera.value = false
  }
  function seekCamera() {
    playing.value = false
    finished.value = false
    followCamera.value = true
    rotate.value = false
    group.value = undefined
    const location = hosts.value.find(host => host.hostname === current.value?.hostname)?.locations[0]
    cameraCommand.value = {
      key: cameraCommand.value.key + 1, kind: 'seek', explicit: true,
      ...(location ? { target: { lat: location.latitude, lng: location.longitude, distance: 0.4 } } : {}),
    }
  }
  function selectSite(domain: string) {
    selected.value = domain
    const site = statistics.value.sites.find(item => item.domain === domain)
    const location = hosts.value.find(host => site?.hostnames.includes(host.hostname) && host.locations.length)?.locations[0]
    if (location) { followCamera.value = false; focus(location.latitude, location.longitude, 1.2) }
  }
  function reset() {
    generation++
    abort?.abort()
    abort = undefined
    reading.value = false
    fileName.value = ''
    fileProgress.value = 0
    geoOpen.value = false
    playing.value = false
    followCamera.value = true
    finished.value = false
    group.value = undefined
    playbackLocation.value = undefined
    previousStop.value = undefined
    currentStop.value = undefined
    pastTrails.value = []
    querying.value = false
    visits.value = []
    hosts.value = []
    parseInfo.value = undefined
    error.value = ''
    selected.value = ''
    country.value = ''
    siteFilter.value = ''
    startDate.value = ''
    endDate.value = ''
    cursor.value = 0
    canceled.value = false
    source.value = 'live'
    provider.value = 'live'
    shareDialog.value?.close()
    shareOpen.value = false
    engine = new LocationEngine()
    progress.value = { total: 0, completed: 0, resolved: 0, failed: 0 }
    history.replaceState(null, '', location.pathname + location.search)
  }
  function load(input: unknown, demo = false) {
    reset()
    try {
      const result = parseHistory(input)
      if (result.visits.length === 0) throw new Error('분석할 수 있는 공용 웹 방문기록이 없습니다. URL과 방문 시각을 확인해 주세요.')
      visits.value = result.visits
      parseInfo.value = result
      source.value = demo ? 'mock' : 'live'
      provider.value = demo ? 'mock' : 'live'
      if (demo) {
        hosts.value = createMockHosts(result.visits)
        fileName.value = '예제 방문기록 · 합성 데이터'
      }
      ready.value = false
      focus(25, 110, 2.1)
      if (!demo) {
        if (consent.value) void lookup(false)
        else geoOpen.value = true
      }
    } catch (reason) {
      error.value = reason instanceof Error ? reason.message : '방문기록을 읽을 수 없습니다.'
    }
  }
  async function readFile(file?: File, consentAnswered = false) {
    if (!file) return
    error.value = ''
    if (file.size > 20 * 1024 * 1024) { error.value = '파일 크기 제한은 20 MB입니다.'; return }
    if (!file.name.toLowerCase().endsWith('.json')) { error.value = 'JSON 파일을 선택해 주세요.'; return }
    // Ask for the Google check before anything is read, so the check can start as soon as the history loads.
    if (!consentAnswered && !reputation.consent.value) {
      pendingFile.value = file
      reputationPromptOpen.value = true
      return
    }
    reset()
    const run = generation
    reading.value = true
    fileProgress.value = 0
    try {
      const text = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onprogress = event => { if (run === generation && event.lengthComputable) fileProgress.value = Math.round(event.loaded / event.total * 90) }
        reader.onerror = () => reject(new Error('파일 읽기에 실패했습니다.'))
        reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('파일 형식 오류'))
        reader.readAsText(file)
      })
      if (run !== generation) return
      fileProgress.value = 95
      await nextTick()
      await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())))
      if (run !== generation) return
      load(JSON.parse(text))
      fileName.value = file.name
      fileProgress.value = 100
    } catch (reason) {
      if (run !== generation) return
      error.value = reason instanceof SyntaxError ? '올바른 JSON이 아닙니다. 파일의 구문을 확인해 주세요.' : reason instanceof Error ? reason.message : '파일 읽기 실패'
    } finally { if (run === generation) reading.value = false }
  }
  function answerReputation(accepted: boolean) {
    const file = pendingFile.value
    pendingFile.value = undefined
    reputationPromptOpen.value = false
    if (accepted) reputation.accept()
    if (file === 'demo') loadDemo(true)
    else void readFile(file, true)
  }
  // The demo asks for the same Google check consent as an uploaded file.
  function loadDemo(consentAnswered = false) {
    if (!consentAnswered && !reputation.consent.value) {
      pendingFile.value = 'demo'
      reputationPromptOpen.value = true
      return
    }
    load(createDemoHistory(), true)
  }
  function cancelUpload() {
    pendingFile.value = undefined
    reputationPromptOpen.value = false
  }
  function chooseFile(event: Event) {
    if (event.target instanceof HTMLInputElement) void readFile(event.target.files?.[0])
  }
  function drop(event: DragEvent) {
    dragging.value = false
    void readFile(event.dataTransfer?.files[0])
  }
  async function lookup(retryFailed = false) {
    if (!active.value || querying.value || (provider.value === 'live' && !consent.value)) return
    source.value = provider.value
    canceled.value = false
    if (provider.value === 'mock') {
      hosts.value = createMockHosts(analysisVisits.value)
      return
    }
    const run = generation
    querying.value = true
    abort = new AbortController()
    const pending = new Map(hosts.value.filter(host => host.source === 'live').map(host => [host.hostname, host]))
    hosts.value = [...pending.values()]
    try {
      const results = await engine.resolve(analysisVisits.value, {
        signal: abort.signal, retryFailed,
        onProgress: value => { if (run === generation) progress.value = value },
        onHost: value => {
          if (run !== generation) return
          pending.set(value.hostname, value)
          hosts.value = [...pending.values()]
        },
      })
      if (run === generation) hosts.value = results
    } catch (reason) {
      if (run === generation) error.value = reason instanceof Error ? reason.message : '외부 조회에 실패했습니다.'
    } finally { if (run === generation) querying.value = false }
  }
  function cancelLookup() {
    generation++
    abort?.abort()
    abort = undefined
    querying.value = false
    canceled.value = true
  }
  function acceptLocation() {
    consent.value = true
    void lookup(false)
  }
  function withdrawLocation() {
    consent.value = false
    cancelLookup()
  }
  function togglePlay() {
    if (playing.value) { playing.value = false; return }
    if (!globeAvailable.value || !ready.value) return
    rotate.value = false
    followCamera.value = true
    if (motion.value?.state === 'PAUSED' && cameraCommand.value.kind === 'sequence') {
      playing.value = true
      return
    }
    if (finished.value) { cursor.value = 0; group.value = undefined }
    finished.value = false
    playing.value = true
    selectVisit(cursor.value, true, group.value !== undefined)
  }
  watch([startDate, endDate, country], () => { cursor.value = 0; selected.value = ''; cancelPlayback() })
  watch(siteFilter, () => { cursor.value = 0; selected.value = ''; cancelPlayback() })
  function excludeRecord(change: ExclusionChange) {
    changeExclusion(change)
    if (change.scope === 'analysis') { cursor.value = 0; cancelPlayback() }
  }
  function viewComparisonPeriod(period: DayRange) {
    startDate.value = dateText(period.startDay * 86400000) ?? ''
    endDate.value = dateText((period.endDayExclusive - 1) * 86400000) ?? ''
    document.querySelector('[aria-label="방문 궤적"]')?.scrollIntoView({ block: 'start', behavior: 'instant' })
  }
  function jump() {
    const timestamp = Date.parse(`${jumpTime.value}Z`)
    const index = timeline.value.findIndex(visit => visit.timestamp >= timestamp)
    if (index >= 0) { cursor.value = index; seekCamera() }
  }
  function openShare() {
    shareOpen.value = true
    shareDialog.value?.showModal()
  }
  watch(light, value => { document.documentElement.dataset.theme = value ? 'light' : 'dark' })
  onMounted(() => {
    const fragment = new URLSearchParams(location.hash.slice(1))
    if (fragment.has('v') || fragment.has('d')) {
      openShare()
    }
  })
  onUnmounted(() => { abort?.abort() })

  return {
    active, analysisExcluded, analysisVisits, allTrails, arcs, baseStats, cameraCommand, canceled,
    chooseFile, comparisonAnalytics, completed, consent, country, createDemoHistory, current,
    currentGeo, currentGeoDisplay, cursor, dateText, dismissError, dragging, drop, earthPreview,
    endDate, error, excludeRecord, fileName, fileProgress, filtered, focus, globeAvailable, group,
    hosts, hours, integrationConfiguration, jump, jumpTime, light, load, lookup, manualCamera,
    markers, motion, motionStatus, number, openShare, parseInfo, playing, progress, provider,
    querying, readFile, ready, reading, reset, rotate, securityReport, selected, selectedHosts, selectedSite,
    selectedVisits, trail, activeVoid, pastTrails, shareDialog, shareExcluded, shareInput, shareOpen, siteFilter, source, speed,
    startDate, stateLabels, statistics, timeline, timeText, togglePlay, viewAnalytics,
    viewComparisonPeriod, weekdays, cancelLookup, followCamera, seekCamera, selectSite,
    acceptLocation, geoOpen, locationStatus, withdrawLocation,
    reputation, reputationPromptOpen, loadDemo, reputationStatus, answerReputation, cancelUpload, currentThreat,
  }
}
