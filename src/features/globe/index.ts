import { defineAsyncComponent } from 'vue'

export const OrbitGlobe = defineAsyncComponent(() => import('./components/OrbitGlobe.vue'))
export { createCameraFlight, sampleAutomaticFlight, sampleCameraFlight } from './core/camera-flight'
export { legAngle, makeArcs, makeMarkers, THREAT_COLOR, trailPoints, voidPoint, VOID_ALTITUDE } from './core/globe-data'
export type { TrailLeg, VoidPoint } from './core/globe-data'
export { desiredMarkerRadiusPx, projectMarkerRadius } from './core/marker-scale'
export { MotionClock, dwellDurationMs, flightDurationMs, motionProgress } from './core/motion-clock'
export { playbackGroup } from './core/playback-groups'
export type { CameraFlight } from './core/camera-flight'
export type { CameraCommand, Marker, MotionKind, MotionState, MotionStatus, OrbitArc, PlaybackGroup } from './types'
