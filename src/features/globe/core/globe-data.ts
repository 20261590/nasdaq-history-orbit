import type { HostLocation, SiteStat, Visit } from '../../../shared/types'

export interface Marker {
  readonly lat: number
  readonly lng: number
  readonly domains: readonly string[]
  readonly count: number
  readonly radius: number
  readonly color: string
  readonly active?: boolean
}

export interface OrbitArc {
  readonly startLat: number
  readonly startLng: number
  readonly endLat: number
  readonly endLng: number
}

export function makeMarkers(hosts: readonly HostLocation[], sites: readonly SiteStat[], selected: string): Marker[] {
  const domainByHost = new Map(sites.flatMap(site => site.hostnames.map(host => [host, site] as const)))
  const groups = new Map<string, { lat: number; lng: number; domains: Set<string>; count: number }>()
  for (const host of hosts) {
    const site = domainByHost.get(host.hostname)
    if (!site) continue
    for (const location of host.locations) {
      const key = `${location.latitude.toFixed(2)},${location.longitude.toFixed(2)}`
      const group = groups.get(key) ?? { lat: location.latitude, lng: location.longitude, domains: new Set(), count: 0 }
      if (!group.domains.has(site.domain)) group.count += site.count
      group.domains.add(site.domain)
      groups.set(key, group)
    }
  }
  return [...groups.values()].slice(0, 1500).map(group => ({
    lat: group.lat, lng: group.lng, domains: [...group.domains], count: group.count,
    radius: Math.min(1.25, 0.3 + Math.log2(group.count + 1) * 0.1),
    color: group.domains.has(selected) ? '#ffffff' : '#f5d13d',
    active: group.domains.has(selected),
  }))
}

export function makeArcs(visits: readonly Visit[], hosts: readonly HostLocation[]): OrbitArc[] {
  const byHost = new Map(hosts.map(host => [host.hostname, host.locations[0]]))
  const arcs: OrbitArc[] = []
  for (let index = 0; index + 1 < visits.length; index++) {
    const from = visits[index]
    const to = visits[index + 1]
    if (!from || !to || to.order !== from.order + 1) continue
    const start = byHost.get(from.hostname)
    const end = byHost.get(to.hostname)
    if (!start || !end || (start.latitude === end.latitude && start.longitude === end.longitude)) continue
    arcs.push({ startLat: start.latitude, startLng: start.longitude, endLat: end.latitude, endLng: end.longitude })
  }
  return arcs
}

export type TrailPoint = readonly [lat: number, lng: number, altitude: number]

const toRadians = Math.PI / 180

/**
 * Points along the great circle from an arc's start toward its end, stopping at `upTo` (0–1)
 * of the way. The path lifts slightly off the surface in the middle so it reads as a route.
 */
/** Great-circle angle between an arc's endpoints, in degrees. */
export function legAngle(arc: OrbitArc): number {
  const [aLat, aLng, bLat, bLng] = [arc.startLat, arc.startLng, arc.endLat, arc.endLng].map(value => value * toRadians) as [number, number, number, number]
  const cosine = Math.sin(aLat) * Math.sin(bLat) + Math.cos(aLat) * Math.cos(bLat) * Math.cos(bLng - aLng)
  return Math.acos(Math.min(1, Math.max(-1, cosine))) / toRadians
}

export function trailPoints(arc: OrbitArc, upTo: number, segments = 64): TrailPoint[] {
  const vector = (lat: number, lng: number) => [
    Math.cos(lat * toRadians) * Math.cos(lng * toRadians),
    Math.cos(lat * toRadians) * Math.sin(lng * toRadians),
    Math.sin(lat * toRadians),
  ] as const
  const a = vector(arc.startLat, arc.startLng)
  const b = vector(arc.endLat, arc.endLng)
  const angle = Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])))
  const lift = Math.min(0.15, angle * 0.1)
  const end = Math.min(1, Math.max(0, upTo))
  const count = Math.max(1, Math.ceil(end * segments))
  const points: TrailPoint[] = []
  for (let index = 0; index <= count; index++) {
    const fraction = (index / count) * end
    let x: number, y: number, z: number
    if (angle < 1e-9) [x, y, z] = a
    else {
      const wa = Math.sin((1 - fraction) * angle) / Math.sin(angle)
      const wb = Math.sin(fraction * angle) / Math.sin(angle)
      x = wa * a[0] + wb * b[0]; y = wa * a[1] + wb * b[1]; z = wa * a[2] + wb * b[2]
    }
    points.push([Math.asin(Math.max(-1, Math.min(1, z))) / toRadians, Math.atan2(y, x) / toRadians, Math.sin(Math.PI * fraction) * lift])
  }
  return points
}
