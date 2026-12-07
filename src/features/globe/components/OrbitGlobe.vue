<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import {
  AmbientLight, CanvasTexture, Color, ConeGeometry, DirectionalLight, Mesh, MeshBasicMaterial, MeshPhongMaterial, PerspectiveCamera,
  Sprite, SpriteMaterial, SRGBColorSpace,
  Raycaster, Scene, Vector2, Vector3, WebGLRenderer,
} from 'three'
import ThreeGlobe from 'three-globe'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { legAngle, THREAT_COLOR, trailPoints } from '../core/globe-data'
import { paintBlackHole } from '../core/black-hole'
import type { Marker, OrbitArc, TrailLeg, VoidPoint } from '../core/globe-data'
import { projectMarkerRadius } from '../core/marker-scale'
import { createCameraFlight, sampleAutomaticFlight, sampleCameraFlight } from '../core/camera-flight'
import type { CameraFlight } from '../core/camera-flight'
import { MotionClock, motionProgress } from '../core/motion-clock'
import type { CameraCommand, MotionStatus } from '../core/motion-clock'

const props = defineProps<{
  markers: readonly Marker[]
  arcs: readonly OrbitArc[]
  command: CameraCommand
  playing: boolean
  speed: number
  rotate: boolean
  /** The leg being flown during playback; drawn in step with the camera. */
  trail?: TrailLeg
  /** Where visits with no known location are sent; drawn as a black hole above the route. */
  voidPoint?: VoidPoint
  /** Recently flown legs, newest first; drawn fading out behind the current one. */
  pastTrails?: readonly TrailLeg[]
}>()
const emit = defineEmits<{
  select: [domain: string]; ready: []; unsupported: []; interact: []
  status: [status: MotionStatus]; completed: [key: number]
}>()
const root = ref<HTMLDivElement>()
const unavailable = ref(false)
const cameraRadius = ref(0)
const markerMinimumPx = ref(0)
const markerMaximumPx = ref(0)
const connection = 'connection' in navigator && typeof navigator.connection === 'object' && navigator.connection !== null
  ? navigator.connection : undefined
const reducedQuality = ref(navigator.hardwareConcurrency <= 4 || Boolean(connection && 'saveData' in connection && connection.saveData))
let renderer: WebGLRenderer | undefined
let globe: ThreeGlobe | undefined
let controls: OrbitControls | undefined
let camera: PerspectiveCamera | undefined
let observer: ResizeObserver | undefined
let visibilityObserver: IntersectionObserver | undefined
let frame = 0
let visible = true
let flight: CameraFlight | undefined
const clock = new MotionClock()
let hasTracked = false
let manuallyMoved = false
let arrivalRendered = false
const velocity = new Vector3()
let lastPublished = 0
let lastState = clock.state
let lastKey = -1
let renderedFrames = 0
let slowFrames = 0
let previousFrame = 0
let lastMarkerScaleRadius = 0
let lastMarkerScaleAt = 0
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

let trailDrawn = -1
const HISTORY_ALPHA = [0.55, 0.38, 0.24, 0.12]
type TrailPath = { points: ReturnType<typeof trailPoints>; color: string; dash: number; gap: number }
const dotsFor = (leg: OrbitArc) => Math.min(90, Math.max(8, legAngle(leg) / 1.2))
let historyPaths: TrailPath[] = []
function rebuildHistory() {
  historyPaths = (props.pastTrails ?? []).slice(0, HISTORY_ALPHA.length).map((leg, index) => {
    const dots = dotsFor(leg)
    const rgb = leg.threat ? '255, 77, 79' : leg.void ? '182, 156, 255' : '245, 209, 61'
    return { points: trailPoints(leg, 1), color: `rgba(${rgb}, ${HISTORY_ALPHA[index]})`, dash: 0.55 / dots, gap: 0.45 / dots }
  })
}
const TRAIL_COLOR = '#f5d13d'
const VOID_TRAIL_COLOR = '#b69cff'
const arrowMaterial = new MeshBasicMaterial({ color: TRAIL_COLOR })
const trailArrow = new Mesh(new ConeGeometry(0.42, 1.2, 10), arrowMaterial)
trailArrow.visible = false

// A Gargantua-style black hole painted once and shown as a camera-facing sprite.
const BLACK_HOLE_SIZE = 36
const blackHole = new Sprite(new SpriteMaterial({ transparent: true, depthWrite: false }))
blackHole.scale.set(BLACK_HOLE_SIZE, BLACK_HOLE_SIZE / 2, 1)
blackHole.visible = false
function blackHoleTexture() {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  paintBlackHole(canvas)
  const texture = new CanvasTexture(canvas)
  texture.colorSpace = SRGBColorSpace
  return texture
}
let blackHoleTime = 0
function placeVoid() {
  if (!globe || !props.voidPoint) { blackHole.visible = false; return }
  const at = globe.getCoords(props.voidPoint.lat, props.voidPoint.lng, props.voidPoint.alt)
  blackHole.position.set(at.x, at.y, at.z)
  blackHole.visible = true
}
const coneAxis = new Vector3(0, 1, 0)
// Grow the playback trail with the camera so the line and the flight move together.
function drawTrail(progress: number) {
  if (!globe) return
  if (!props.trail) {
    if (trailDrawn !== -1) globe.pathsData(historyPaths)
    trailDrawn = -1
    trailArrow.visible = false
    return
  }
  const step = Math.round(Math.min(1, Math.max(0, progress)) * 100) / 100
  if (step === trailDrawn) return
  trailDrawn = step
  if (step <= 0) { globe.pathsData(historyPaths); trailArrow.visible = false; return }
  const points = trailPoints(props.trail, step)
  // Keep dots the same size on screen as the line grows: dash sizes are fractions of the drawn path.
  const dots = dotsFor(props.trail)
  const color = props.trail.threat ? THREAT_COLOR : props.trail.void ? VOID_TRAIL_COLOR : TRAIL_COLOR
  globe.pathsData([...historyPaths, { points, color, dash: 0.55 / dots / step, gap: 0.45 / dots / step }])
  arrowMaterial.color.set(color)
  const head = points[points.length - 1]
  const before = points[Math.max(0, points.length - 2)]
  if (!head || !before) { trailArrow.visible = false; return }
  const tip = globe.getCoords(head[0], head[1], head[2])
  const back = globe.getCoords(before[0], before[1], before[2])
  const direction = new Vector3(tip.x - back.x, tip.y - back.y, tip.z - back.z)
  if (direction.lengthSq() < 1e-12) return
  trailArrow.position.set(tip.x, tip.y, tip.z)
  trailArrow.quaternion.setFromUnitVectors(coneAxis, direction.normalize())
  trailArrow.visible = true
}
function trailProgress(): number {
  const moving = clock.state === 'ACCELERATING' || clock.state === 'CRUISING' || clock.state === 'DECELERATING'
  if (moving && clock.kind === 'sequence') return motionProgress(clock.progress)
  if (clock.state === 'PAUSED' || clock.state === 'MANUAL') return Math.max(0, trailDrawn)
  return 1
}

function updateData() {
  updateMarkerScale(true)
  globe?.pointsData([...props.markers])
  globe?.arcsData([...props.arcs])
}

function updateMarkerScale(force = false) {
  if (!globe || !camera || !root.value) return
  const radius = camera.position.length()
  const now = performance.now()
  if (!force && now - lastMarkerScaleAt < 160
    && Math.abs(radius - lastMarkerScaleRadius) / Math.max(1, lastMarkerScaleRadius) < 0.1) return
  const globeRadius = globe.getGlobeRadius()
  const height = root.value.clientHeight
  const projected = props.markers.map(marker =>
    projectMarkerRadius(marker, radius, globeRadius, height, camera?.fov ?? 40))
  globe.pointRadius(point => projectMarkerRadius(
    point as Marker, radius, globeRadius, height, camera?.fov ?? 40,
  ).worldRadius)
  cameraRadius.value = radius
  markerMinimumPx.value = projected.length ? Math.min(...projected.map(item => item.screenRadiusPx)) : 0
  markerMaximumPx.value = projected.length ? Math.max(...projected.map(item => item.screenRadiusPx)) : 0
  lastMarkerScaleRadius = radius
  lastMarkerScaleAt = now
}

function applyQuality() {
  renderer?.setPixelRatio(Math.min(devicePixelRatio, reducedQuality.value ? 1 : 2))
  globe?.pointResolution(reducedQuality.value ? 6 : 10)
  globe?.arcCurveResolution(reducedQuality.value ? 32 : 64)
  globe?.arcCircularResolution(reducedQuality.value ? 4 : 6)
}
function updateActivity() {
  if (visible && !document.hidden) globe?.resumeAnimation()
  else globe?.pauseAnimation()
}

function publish(force = false) {
  const now = performance.now()
  const changed = clock.state !== lastState || clock.key !== lastKey
  if (!force && !changed && (clock.state === 'IDLE' || clock.state === 'MANUAL' || now - lastPublished < 100)) return
  lastPublished = now
  lastState = clock.state
  lastKey = clock.key
  emit('status', clock.status())
}

function manualControl() {
  flight = undefined
  velocity.set(0, 0, 0)
  manuallyMoved = true
  arrivalRendered = false
  clock.manual()
  previousFrame = 0
  publish(true)
  emit('interact')
}

function applyCommand(initial = false) {
  if (!globe || !camera) return
  const command = props.command
  if (command.kind === 'sequence' && !command.explicit && clock.state !== 'IDLE') return
  if (command.kind === 'cancel' || !command.target) {
    if (clock.start(command, 0, 0)) flight = undefined
    if (!props.playing) clock.pause()
    previousFrame = 0
    arrivalRendered = false
    publish(true)
    return
  }
  const target = command.target
  const fit = target.distance >= 2 ? Math.max(1, 1 / camera.aspect)
    : Math.max(1, 0.82 / camera.aspect)
  const altitude = (1 + target.distance) * fit - 1
  const coordinates = globe.getCoords(target.lat, target.lng, altitude)
  const destination = new Vector3(coordinates.x, coordinates.y, coordinates.z)
  if (initial && command.kind === 'view') camera.position.copy(destination)
  // Drain OrbitControls' residual deltas without moving the visible start transform.
  if (controls) {
    const position = camera.position.clone()
    controls.enableDamping = false
    controls.autoRotate = false
    controls.update()
    camera.position.copy(position)
    controls.update()
  }
  const playback = command.kind === 'sequence'
  const sameDirection = camera.position.clone().normalize().distanceTo(destination.clone().normalize()) < 1e-8
  if (playback && sameDirection) destination.setLength(camera.position.length())
  const nearRadius = hasTracked ? flight?.endRadius ?? camera.position.length() : undefined
  const nextFlight = createCameraFlight(camera.position, destination, {
    globeRadius: globe.getGlobeRadius(), adaptive: playback, velocity: playback ? new Vector3() : velocity,
    ...(playback && nearRadius !== undefined ? { nearRadius } : {}),
  })
  const previewDuration = camera.position.distanceTo(destination) < 1e-8 ? 0 : 3500
  if (!clock.start(command, nextFlight.distanceKm, previewDuration, props.speed)) return
  flight = nextFlight
  arrivalRendered = false
  hasTracked = playback
  manuallyMoved = false
  previousFrame = 0
  if (!props.playing) clock.pause()
  publish(true)
}

watch(() => [props.markers, props.arcs, props.playing, props.speed], updateData)
watch(() => props.trail, () => { trailDrawn = -1; drawTrail(props.trail ? trailProgress() : 0) })
watch(() => props.voidPoint, placeVoid)
watch(() => props.pastTrails, () => {
  rebuildHistory()
  trailDrawn = -1
  if (props.trail) drawTrail(trailProgress())
  else globe?.pathsData(historyPaths)
})
watch(() => props.command, () => applyCommand(), { flush: 'sync' })
watch(() => props.playing, playing => {
  previousFrame = 0
  if (playing) clock.resume()
  else { clock.pause(); velocity.set(0, 0, 0) }
  publish(true)
}, { flush: 'sync' })
watch(() => props.rotate, rotating => { if (rotating) manualControl() })

function pick(event: MouseEvent) {
  if (!renderer || !camera || !globe) return
  const rect = renderer.domElement.getBoundingClientRect()
  const pointer = new Vector2((event.clientX - rect.left) / rect.width * 2 - 1, -(event.clientY - rect.top) / rect.height * 2 + 1)
  const ray = new Raycaster()
  ray.setFromCamera(pointer, camera)
  const hit = ray.intersectObject(globe, true).find(item => item.object instanceof Mesh)
  if (!hit) return
  let closest: Marker | undefined
  let distance = 12
  for (const marker of props.markers) {
    const point = globe.getCoords(marker.lat, marker.lng, 0.02)
    const d = hit.point.distanceTo(new Vector3(point.x, point.y, point.z))
    if (d < distance) { closest = marker; distance = d }
  }
  const domain = closest?.domains[0]
  if (domain) emit('select', domain)
}

onMounted(() => {
  if (!root.value) return
  try {
    renderer = new WebGLRenderer({ antialias: true, alpha: false })
  } catch (error) {
    if (!(error instanceof Error)) throw error
    unavailable.value = true
    emit('unsupported')
    return
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setClearColor(new Color('#0b0b0c'))
  renderer.domElement.setAttribute('aria-label', '방문 사이트의 추정 IP 위치를 보여 주는 3D 지구본. 드래그로 회전하고 스크롤로 확대합니다.')
  renderer.domElement.setAttribute('role', 'img')
  root.value.append(renderer.domElement)
  const scene = new Scene()
  camera = new PerspectiveCamera(40, 1, 0.1, 2000)
  camera.position.set(0, 90, 330)
  controls = new OrbitControls(camera, renderer.domElement)
  controls.enableDamping = true
  controls.minDistance = 104
  controls.maxDistance = 500
  controls.enablePan = false
  controls.autoRotateSpeed = 0.3
  controls.addEventListener('start', manualControl)
  globe = new ThreeGlobe({ animateIn: false })
    .globeImageUrl(`${import.meta.env.BASE_URL}earth.webp`)
    .atmosphereColor('#438ca8').atmosphereAltitude(0.14)
    .pointLat('lat').pointLng('lng').pointColor('color').pointRadius('radius')
    .pointAltitude(0.015).pointResolution(10).pointsMerge(true).pointsTransitionDuration(0)
    // Preview and full-period arcs are quiet, still dotted lines with the same dot size as the trail.
    .arcColor(() => 'rgba(245, 209, 61, 0.5)').arcAltitudeAutoScale(0.35).arcStroke(0.3)
    .arcDashLength(arc => 0.55 / dotsFor(arc as OrbitArc)).arcDashGap(arc => 0.45 / dotsFor(arc as OrbitArc))
    .arcDashAnimateTime(0).arcsTransitionDuration(0)
    .pathPoints('points').pathPointLat((point: unknown) => (point as number[])[0] ?? 0)
    .pathPointLng((point: unknown) => (point as number[])[1] ?? 0).pathPointAlt((point: unknown) => (point as number[])[2] ?? 0)
    .pathColor('color').pathStroke(0.9).pathResolution(1).pathTransitionDuration(0)
    .pathDashLength('dash').pathDashGap('gap')
  globe.globeMaterial(new MeshPhongMaterial({ color: '#8daecb', shininess: 6 }))
  blackHole.material.map = blackHoleTexture()
  blackHole.material.needsUpdate = true
  globe.add(trailArrow, blackHole)
  placeVoid()
  scene.add(globe, new AmbientLight(0xffffff, 2))
  const light = new DirectionalLight(0xc7e8ff, 2)
  light.position.set(-150, 100, 250)
  scene.add(light)
  applyQuality()
  globe.onGlobeReady(() => emit('ready'))
  updateData()
  applyCommand(true)
  observer = new ResizeObserver(([entry]) => {
    if (!entry || !camera || !renderer) return
    const { width, height } = entry.contentRect
    renderer.setSize(width, height)
    camera.aspect = width / Math.max(height, 1)
    camera.updateProjectionMatrix()
    applyQuality()
    if (!manuallyMoved && props.command.kind === 'view' && props.command.target && props.command.target.distance >= 2) applyCommand()
  })
  observer.observe(root.value)
  visibilityObserver = new IntersectionObserver(([entry]) => {
    visible = entry?.isIntersecting ?? false
    previousFrame = 0
    updateActivity()
  })
  visibilityObserver.observe(root.value)
  document.addEventListener('visibilitychange', updateActivity)
  renderer.domElement.addEventListener('click', pick)
  const render = (now: number) => {
    frame = requestAnimationFrame(render)
    if (!visible || document.hidden || !camera || !renderer || !controls) { previousFrame = 0; return }
    if (previousFrame && !reducedQuality.value) {
      renderedFrames++
      if (now - previousFrame > 1000 / 30) slowFrames++
      if (renderedFrames === 90) {
        if (slowFrames >= 45) { reducedQuality.value = true; applyQuality() }
        renderedFrames = 0
        slowFrames = 0
      }
    }
    let delta = previousFrame ? now - previousFrame : 0
    previousFrame = now
    if (arrivalRendered && clock.state === 'DECELERATING' && clock.progress === 1) {
      clock.confirmArrival()
      arrivalRendered = false
      delta = 0
    }
    clock.advance(delta, props.speed)
    const moving = clock.state === 'ACCELERATING' || clock.state === 'CRUISING' || clock.state === 'DECELERATING'
    if (flight && moving) {
      const before = camera.position.clone()
      if (reduced) clock.finishFlight()
      if (clock.kind === 'sequence') sampleAutomaticFlight(flight, motionProgress(clock.progress), camera.position)
      else sampleCameraFlight(flight, clock.flightElapsed, camera.position)
      if (delta > 0) velocity.copy(camera.position).sub(before).divideScalar(delta)
    }
    const controlled = moving || clock.state === 'DWELLING' || clock.state === 'PAUSED'
      || (clock.kind === 'sequence' && clock.state === 'IDLE')
    controls.enableDamping = !controlled
    controls.autoRotate = props.rotate && !reduced && !controlled
    if (controlled) camera.lookAt(0, 0, 0)
    else controls.update()
    drawTrail(trailProgress())
    if (blackHole.visible && !reduced) {
      blackHoleTime += delta
      const pulse = 1 + Math.sin(blackHoleTime / 650) * 0.04
      blackHole.scale.set(BLACK_HOLE_SIZE * pulse, BLACK_HOLE_SIZE * pulse / 2, 1)
    }
    renderer.render(scene, camera)
    updateMarkerScale()
    // Dwell begins only after the exact endpoint has actually been rendered.
    if (clock.state === 'DECELERATING' && clock.progress === 1) {
      const arrived = !flight || camera.position.distanceTo(flight.destination.clone().multiplyScalar(flight.endRadius)) < 1e-5
      if (arrived) {
        velocity.set(0, 0, 0)
        if (clock.kind === 'sequence') arrivalRendered = true
        else clock.confirmArrival()
      }
    }
    publish()
    const completed = clock.takeCompletion()
    if (completed !== undefined) emit('completed', completed)
  }
  frame = requestAnimationFrame(render)
})

onUnmounted(() => {
  cancelAnimationFrame(frame)
  observer?.disconnect()
  visibilityObserver?.disconnect()
  document.removeEventListener('visibilitychange', updateActivity)
  renderer?.domElement.removeEventListener('click', pick)
  controls?.dispose()
  globe?._destructor()
  globe?.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
      if (material instanceof MeshPhongMaterial) material.map?.dispose()
      material.dispose()
    }
  })
  blackHole.material.map?.dispose()
  blackHole.material.dispose()
  renderer?.dispose()
  renderer?.forceContextLoss()
})
</script>

<template>
  <div ref="root" class="globe-canvas" data-testid="globe" :data-markers="markers.length" :data-arcs="arcs.length" :data-quality="reducedQuality ? 'reduced' : 'standard'" :data-camera-radius="cameraRadius.toFixed(2)" :data-marker-min-px="markerMinimumPx.toFixed(2)" :data-marker-max-px="markerMaximumPx.toFixed(2)">
    <p v-if="reducedQuality && !unavailable" class="render-quality-note" role="status">기기 성능에 맞춰 표시 해상도를 낮췄습니다.</p>
    <div v-if="unavailable" role="status" class="webgl-error">
      <h2>3D 지구본을 시작할 수 없습니다</h2>
      <p>WebGL을 지원하는 브라우저에서 하드웨어 가속을 켜 주세요. 아래 통계와 위치 목록, 공유 기능은 계속 사용할 수 있습니다.</p>
    </div>
  </div>
</template>
