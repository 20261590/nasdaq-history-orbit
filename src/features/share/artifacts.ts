import QRCode from 'qrcode'
import {
  QR_MAX_URL_LENGTH,
  buildShareUrl,
  findPeakHour,
  formatPercent,
  formatUtcPeriod,
} from './codec'
import type { ShareArtifacts, ShareInput } from './types'

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',')
  const base64 = parts[1]
  if (!base64) {
    throw new Error('QR 이미지 데이터 변환에 실패했습니다.')
  }
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i)
  }
  return new Blob([bytes], { type: 'image/png' })
}

export async function generateQrPng(url: string): Promise<Blob> {
  if (url.length > QR_MAX_URL_LENGTH) {
    throw new Error('공유 URL이 길어 QR 코드를 생성할 수 없습니다.')
  }
  for (const errorCorrectionLevel of ['H', 'Q', 'M', 'L'] as const) {
    try {
      const dataUrl = await QRCode.toDataURL(url, {
        type: 'image/png',
        width: 320,
        margin: 4,
        errorCorrectionLevel,
        color: {
          dark: '#0c0c0d',
          light: '#ffffff',
        },
      })
      return dataUrlToBlob(dataUrl)
    } catch {
      // Retry dense payloads with the next available correction level.
    }
  }
  throw new Error('공유 URL을 QR 코드에 담을 수 없습니다.')
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.lineTo(x + w - r, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + r)
  ctx.lineTo(x + w, y + h - r)
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h)
  ctx.lineTo(x + r, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - r)
  ctx.lineTo(x, y + r)
  ctx.quadraticCurveTo(x, y, x + r, y)
  ctx.closePath()
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('결과 카드 PNG 생성에 실패했습니다.'))
        return
      }
      resolve(blob)
    }, 'image/png')
  })
}

export async function generateResultPng(input: ShareInput): Promise<Blob> {
  if (typeof document === 'undefined') {
    throw new Error('브라우저 환경에서만 결과 PNG를 생성할 수 있습니다.')
  }

  const width = 1200
  const height = 680
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height

  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Canvas 2D 컨텍스트를 초기화할 수 없습니다.')
  }

  const FONT = '"Pretendard Variable", Pretendard, Inter, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif'
  const C = {
    bg: '#0c0c0d', panel: '#141416', border: '#28282c', text: '#f4f4f5',
    muted: '#9b9ba3', accent: '#f5d13d', track: '#232327',
  }
  const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`

  // 배경: 거의 검은 바탕에 오른쪽 위로 은은한 노란 빛
  ctx.fillStyle = C.bg
  ctx.fillRect(0, 0, width, height)
  const glow = ctx.createRadialGradient(width - 120, 40, 0, width - 120, 40, 520)
  glow.addColorStop(0, 'rgba(245, 209, 61, 0.16)')
  glow.addColorStop(1, 'rgba(245, 209, 61, 0)')
  ctx.fillStyle = glow
  ctx.fillRect(0, 0, width, height)

  // 헤더: 로고 배지 + 제목
  drawRoundedRect(ctx, 48, 36, 36, 36, 9)
  ctx.fillStyle = C.accent
  ctx.fill()
  ctx.fillStyle = '#1b1600'
  ctx.font = font(700, 22)
  ctx.textAlign = 'center'
  ctx.fillText('◎', 66, 62)
  ctx.textAlign = 'left'
  ctx.fillStyle = C.text
  ctx.font = font(600, 18)
  ctx.fillText('History Orbit', 96, 61)
  ctx.fillStyle = C.accent
  ctx.font = font(600, 14)
  ctx.fillText('ANONYMIZED SUMMARY', 1152 - ctx.measureText('ANONYMIZED SUMMARY').width, 61)

  ctx.fillStyle = C.text
  ctx.font = font(700, 36)
  ctx.fillText('나의 웹 궤도 요약 리포트', 48, 128)
  ctx.fillStyle = C.muted
  ctx.font = font(400, 17)
  const sourceLabel = input.source === 'mock' ? '데모 데이터' : '로컬 분석'
  ctx.fillText(`${formatUtcPeriod(input.period)}  ·  ${sourceLabel}`, 48, 160)

  const panel = (x: number, y: number, w: number, h: number) => {
    drawRoundedRect(ctx, x, y, w, h, 16)
    ctx.fillStyle = C.panel
    ctx.fill()
    ctx.strokeStyle = C.border
    ctx.lineWidth = 1
    ctx.stroke()
  }

  // 핵심 지표 카드 4개
  const peakHour = findPeakHour(input.activity.hours)
  const kpis = [
    { label: '총 방문 이벤트', value: input.total.toLocaleString(), unit: '건' },
    { label: '고유 사이트', value: input.uniqueSites.toLocaleString(), unit: '개' },
    { label: '위치 추정률', value: formatPercent(input.locationRate), unit: `${input.locatedSites.toLocaleString()}개 확인` },
    { label: '주 활동 시간 · 세션', value: peakHour === null ? '-' : `${peakHour}시`, unit: `${input.activity.sessions.toLocaleString()}세션` },
  ]
  const cardWidth = 264
  const cardGap = 16
  kpis.forEach((kpi, index) => {
    const x = 48 + index * (cardWidth + cardGap)
    const y = 188
    panel(x, y, cardWidth, 112)
    ctx.fillStyle = C.muted
    ctx.font = font(500, 15)
    ctx.fillText(kpi.label, x + 22, y + 36)
    ctx.fillStyle = C.text
    ctx.font = font(700, 32)
    ctx.fillText(kpi.value, x + 22, y + 84)
    const valueWidth = ctx.measureText(kpi.value).width
    ctx.fillStyle = C.muted
    ctx.font = font(500, 15)
    ctx.fillText(kpi.unit, x + 22 + valueWidth + 8, y + 84, cardWidth - valueWidth - 40)
  })

  // 막대 목록: 이름, 값, 노란 막대
  const bars = (x: number, y: number, rows: readonly { label: string; value: string; ratio: number }[]) => {
    rows.forEach((row, index) => {
      const rowY = y + index * 38
      ctx.fillStyle = C.text
      ctx.font = font(500, 16)
      ctx.fillText(row.label, x, rowY, 300)
      ctx.fillStyle = C.muted
      ctx.font = font(600, 15)
      const valueWidth = ctx.measureText(row.value).width
      ctx.fillText(row.value, x + 496 - valueWidth, rowY)
      drawRoundedRect(ctx, x, rowY + 12, 496, 6, 3)
      ctx.fillStyle = C.track
      ctx.fill()
      drawRoundedRect(ctx, x, rowY + 12, Math.max(6, 496 * Math.min(1, row.ratio)), 6, 3)
      ctx.fillStyle = C.accent
      ctx.fill()
    })
  }

  // 좌측 패널: 추정 국가 분포 (고유 사이트 수 기준)
  panel(48, 320, 544, 270)
  ctx.fillStyle = C.text
  ctx.font = font(700, 19)
  ctx.fillText('추정 국가 분포', 70, 360)
  const titleWidth = ctx.measureText('추정 국가 분포').width
  ctx.fillStyle = C.muted
  ctx.font = font(400, 14)
  ctx.fillText('고유 사이트 수 기준', 70 + titleWidth + 12, 360)
  const topCountries = input.countries.slice(0, 5)
  if (topCountries.length === 0) {
    ctx.fillStyle = C.muted
    ctx.font = font(400, 16)
    ctx.fillText('표시할 국가 분포 데이터가 없습니다.', 70, 404)
  } else {
    const most = Math.max(...topCountries.map(item => item.count), 1)
    bars(70, 398, topCountries.map(item => ({ label: item.label, value: `${item.count.toLocaleString()}개`, ratio: item.count / most })))
  }

  // 우측 패널: 익명 상위 사이트 비중 + 활동 요약
  panel(608, 320, 544, 270)
  ctx.fillStyle = C.text
  ctx.font = font(700, 19)
  ctx.fillText('익명 상위 사이트 비중', 630, 360)
  const topSites = input.topSites.slice(0, 3)
  if (topSites.length === 0) {
    ctx.fillStyle = C.muted
    ctx.font = font(400, 16)
    ctx.fillText('익명 상위 사이트 집계 없음', 630, 404)
  } else {
    bars(630, 398, topSites.map(site => ({ label: `#${site.rank}`, value: `${formatPercent(site.share)} · ${site.count.toLocaleString()}건`, ratio: site.share })))
  }
  const footLines = [
    `심야 이벤트 ${input.activity.lateNightEvents.toLocaleString()}건 · 도메인 전환 ${input.activity.domainSwitches.toLocaleString()}건`,
    input.comparison
      ? `기간 비교 A ${input.comparison.a.total.toLocaleString()}건 · B ${input.comparison.b.total.toLocaleString()}건`
      : `분석 제외 ${input.privacy.analysisExcludedCount.toLocaleString()}건 · 공유 전용 제외 ${input.privacy.shareExcludedCount.toLocaleString()}건`,
  ]
  ctx.fillStyle = C.muted
  ctx.font = font(400, 15)
  footLines.forEach((text, index) => ctx.fillText(text, 630, 548 + index * 24, 500))

  // 하단 면책 및 프라이버시 고지
  ctx.fillStyle = C.muted
  ctx.font = font(400, 13)
  ctx.fillText(
    '원본 URL·사이트명·IP·개별 시각은 포함되지 않습니다. 활동 수치는 이벤트 수이며 체류시간·생산성·실제 사용시간이 아닙니다.',
    48,
    626,
  )
  ctx.fillText('기간은 UTC 일 단위 기준이며 종료 경계일(endDayExclusive)은 포함하지 않습니다.', 48, 650)

  return canvasToPngBlob(canvas)
}

export async function createShareArtifacts(
  input: ShareInput,
  baseUrl?: string,
): Promise<ShareArtifacts> {
  const url = buildShareUrl(input, baseUrl)
  const [qrPng, resultPng] = await Promise.all([
    generateQrPng(url),
    generateResultPng(input),
  ])
  return { url, qrPng, resultPng }
}
