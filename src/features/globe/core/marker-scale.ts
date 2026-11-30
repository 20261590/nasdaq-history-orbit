import type { Marker } from './globe-data'

export interface MarkerProjection {
  readonly worldRadius: number
  readonly screenRadiusPx: number
}

export function desiredMarkerRadiusPx(marker: Marker): number {
  const relative = Math.max(0, Math.min(1, (marker.radius - 0.3) / 0.95))
  return Math.min(7, 3 + relative * 3 + (marker.active ? 1 : 0))
}

/** Keeps marker size stable in screen space while retaining count-based differences. */
export function projectMarkerRadius(
  marker: Marker, cameraRadius: number, globeRadius: number, viewportHeight: number, fovDegrees: number,
): MarkerProjection {
  const surfaceDistance = Math.max(12, cameraRadius - globeRadius)
  const worldPerPixel = 2 * Math.tan(fovDegrees * Math.PI / 360) * surfaceDistance
    / Math.max(1, viewportHeight)
  const desired = desiredMarkerRadiusPx(marker)
  const worldRadius = Math.max(0.07, Math.min(1.5, desired * worldPerPixel))
  return { worldRadius, screenRadiusPx: worldRadius / worldPerPixel }
}
