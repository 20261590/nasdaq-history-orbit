/**
 * Paint a Gargantua-style black hole: a soft orange glow, a lensed ring around the shadow,
 * a thin accretion disk seen almost edge-on, and the near side of that disk crossing in front
 * of the shadow. Drawn once into a canvas and shown as a camera-facing sprite.
 */
export function paintBlackHole(canvas: HTMLCanvasElement): void {
  const width = canvas.width
  const height = canvas.height
  const context = canvas.getContext('2d')
  if (!context) return
  const cx = width / 2
  const cy = height / 2
  const shadow = height * 0.17

  context.clearRect(0, 0, width, height)
  context.globalCompositeOperation = 'lighter'

  // Outer glow, wider than it is tall.
  context.save()
  context.translate(cx, cy)
  context.scale(1, 0.6)
  const halo = context.createRadialGradient(0, 0, shadow, 0, 0, width * 0.48)
  halo.addColorStop(0, 'rgba(255, 150, 70, 0.55)')
  halo.addColorStop(0.35, 'rgba(230, 90, 40, 0.22)')
  halo.addColorStop(1, 'rgba(120, 30, 20, 0)')
  context.fillStyle = halo
  context.beginPath()
  context.arc(0, 0, width * 0.48, 0, Math.PI * 2)
  context.fill()
  context.restore()

  // Far side of the disk, bent up and around the shadow by lensing.
  const ring = (radius: number, line: number, color: string, blur: number) => {
    context.save()
    context.shadowColor = color
    context.shadowBlur = blur
    context.strokeStyle = color
    context.lineWidth = line
    context.beginPath()
    context.arc(cx, cy, radius, 0, Math.PI * 2)
    context.stroke()
    context.restore()
  }
  ring(shadow * 1.55, shadow * 0.55, 'rgba(255, 170, 100, 0.55)', shadow * 0.6)
  ring(shadow * 1.3, shadow * 0.22, 'rgba(255, 220, 170, 0.85)', shadow * 0.3)

  // The disk, seen almost edge-on: bright toward the middle, fading out to the sides.
  const disk = (rx: number, ry: number, alpha: number) => {
    const band = context.createLinearGradient(cx - rx, 0, cx + rx, 0)
    band.addColorStop(0, 'rgba(230, 90, 40, 0)')
    band.addColorStop(0.25, `rgba(255, 150, 80, ${alpha * 0.7})`)
    band.addColorStop(0.5, `rgba(255, 245, 225, ${alpha})`)
    band.addColorStop(0.75, `rgba(255, 150, 80, ${alpha * 0.7})`)
    band.addColorStop(1, 'rgba(230, 90, 40, 0)')
    context.fillStyle = band
    context.beginPath()
    context.ellipse(cx, cy, rx, ry, -0.06, 0, Math.PI * 2)
    context.fill()
  }
  disk(width * 0.47, shadow * 0.38, 0.9)

  // The shadow itself, with a thin bright photon ring.
  context.globalCompositeOperation = 'source-over'
  context.fillStyle = '#000000'
  context.beginPath()
  context.arc(cx, cy, shadow, 0, Math.PI * 2)
  context.fill()
  context.globalCompositeOperation = 'lighter'
  ring(shadow * 1.02, Math.max(1.5, shadow * 0.05), 'rgba(255, 235, 200, 0.95)', shadow * 0.15)

  // Near side of the disk passes in front of the lower half of the shadow.
  context.save()
  context.beginPath()
  context.rect(0, cy - shadow * 0.1, width, height)
  context.clip()
  disk(width * 0.4, shadow * 0.3, 0.95)
  context.restore()
  context.globalCompositeOperation = 'source-over'
}
