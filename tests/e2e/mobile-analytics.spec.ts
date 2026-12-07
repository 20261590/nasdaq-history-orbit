import { devices, expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

async function openDemoAnalytics(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: '예제 데이터로 둘러보기' }).click()
  await page.getByRole('button', { name: '검사 없이 계속', exact: true }).click()
  await page.getByRole('button', { name: '분석', exact: true }).click()
}

test.describe('mobile analytics disclosure', () => {
  const phone = devices['iPhone 14']
  test.use({
    viewport: phone.viewport, deviceScaleFactor: phone.deviceScaleFactor,
    isMobile: phone.isMobile, hasTouch: phone.hasTouch, userAgent: phone.userAgent,
  })

  test('overview keeps the summary compact while every site remains available', async ({ page }) => {
    await openDemoAnalytics(page)
    const overview = page.locator('.analytics-overview')
    await expect(page.getByTestId('total-visits')).toHaveText('420회')
    await expect(page.getByTestId('unique-sites')).toHaveText('14개')
    await expect(overview.locator('section > .ranking-list > li')).toHaveCount(5)
    await expect(overview.getByRole('img', { name: '시간대별 방문 요약' }).locator('canvas')).toBeVisible()
    await expect(page.locator('.analysis-filters')).toHaveJSProperty('open', false)
    await expect(overview.locator('.ranking-more')).toHaveJSProperty('open', false)
    await expect(overview.locator('.overview-countries')).toHaveJSProperty('open', false)

    await overview.getByText('사이트 순위 더 보기', { exact: true }).click()
    await expect(overview.locator('.ranking-list > li')).toHaveCount(14)
    await expect(overview.locator('.ranking-more .ranking-list > li').last()).toBeVisible()
    await overview.getByText('국가 분포', { exact: true }).click()
    await expect(overview.getByRole('button', { name: /South Korea/ })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })

  test('session draft and expanded analysis survive tab changes', async ({ page }) => {
    await openDemoAnalytics(page)
    await page.getByRole('tab', { name: '패턴', exact: true }).click()
    const activity = page.locator('.activity-insights-panel')
    await activity.getByText('세션과 상세 활동', { exact: true }).click()
    await activity.getByLabel('세션 분리 간격 (분)').fill('5')
    await activity.getByText('UTC 시간대별 이벤트', { exact: true }).click()
    await activity.getByText('차트 데이터 보기: UTC 시간대별 이벤트·고유 도메인·전환', { exact: true }).click()

    await page.getByRole('tab', { name: '기간 비교', exact: true }).click()
    await page.getByRole('tab', { name: '패턴', exact: true }).click()
    await expect(activity.getByLabel('세션 분리 간격 (분)')).toBeVisible()
    await expect(activity.getByLabel('세션 분리 간격 (분)')).toHaveValue('5')
    await expect(activity.locator('.activity-details')).toHaveJSProperty('open', true)
    const hourly = activity.locator('.report-section').first()
    await expect(hourly).toHaveJSProperty('open', true)
    await expect(hourly.getByRole('table')).toBeVisible()
    await expect(hourly.getByRole('row')).toHaveCount(25)
  })

  test('empty date filters leave truthful zero values and accessible controls', async ({ page }) => {
    await openDemoAnalytics(page)
    await page.getByText('분석 필터', { exact: false }).click()
    await page.locator('.analytics-view').getByLabel('시작일', { exact: true }).fill('2050-01-01')
    await expect(page.getByTestId('total-visits')).toHaveText('0회')
    await expect(page.getByTestId('unique-sites')).toHaveText('0개')
    await expect(page.locator('.analytics-overview').getByText('선택한 조건에 방문 기록이 없습니다.').first()).toBeVisible()
    await page.getByRole('tab', { name: '패턴', exact: true }).click()
    await expect(page.getByRole('img', { name: '요일별 방문 횟수' })).toBeVisible()
    await page.getByText('세션과 상세 활동', { exact: true }).click()
    await expect(page.getByLabel('세션 분리 간격 (분)')).toBeEnabled()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
  })

  test('both consent dialogs disclose transmission before details and return keyboard focus', async ({ page }) => {
    const external: string[] = []
    page.on('request', request => {
      if (/dns\.google|get\.geojs|safebrowsing\.googleapis/u.test(request.url())) external.push(request.url())
    })
    await page.goto('/')
    await page.getByTestId('file-upload').setInputFiles({
      name: 'keyboard.json', mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify([{ url: 'https://example.com/path', timestamp: '2026-11-10T09:00:00Z' }])),
    })
    await page.getByRole('button', { name: '검사 없이 계속', exact: true }).click()
    const location = page.getByRole('dialog', { name: '사이트 위치 표시' })
    await expect(location).toBeVisible()
    const locationDisclosure = location.locator(':scope > p').filter({ hasText: 'Google DNS' })
    await expect(locationDisclosure).toBeVisible()
    await expect(locationDisclosure).toContainText('hostname')
    await expect(locationDisclosure).toContainText('GeoJS')
    await expect(locationDisclosure).toContainText('공용 IP')
    for (let step = 0; step < 7; step++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => document.activeElement?.closest('dialog')?.getAttribute('aria-labelledby'))).toBe('geo-consent-title')
    }
    await page.keyboard.press('Escape')
    await expect(page.getByRole('button', { name: '위치 설정', exact: true })).toBeFocused()

    await page.getByRole('button', { name: '보안', exact: true }).click()
    const scan = page.getByRole('button', { name: '위험 검사', exact: true })
    await scan.click()
    const safe = page.getByRole('dialog', { name: 'Google 위험 검사' })
    const safeDisclosure = safe.locator(':scope > p').filter({ hasText: '4바이트' })
    await expect(safeDisclosure).toBeVisible()
    await expect(safeDisclosure).toContainText('Google')
    await expect(safeDisclosure).toContainText('요청 IP')
    for (let step = 0; step < 7; step++) {
      await page.keyboard.press('Tab')
      expect(await page.evaluate(() => document.activeElement?.closest('dialog')?.getAttribute('aria-labelledby'))).toBe('safe-consent-title')
    }
    await page.keyboard.press('Escape')
    await expect(scan).toBeFocused()
    expect(external).toEqual([])
  })
})

test('comparison cards preserve every value and long domain across responsive widths', async ({ page }, info) => {
  const domain = `${'a'.repeat(60)}.com`
  await page.goto('/')
  await page.getByTestId('file-upload').setInputFiles({
    name: 'responsive-comparison.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([
      { url: `https://${domain}/one`, timestamp: '2026-11-10T09:00:00Z' },
      { url: `https://${domain}/two`, timestamp: '2026-11-10T10:00:00Z' },
      { url: `https://${domain}/before`, timestamp: '2026-11-01T09:00:00Z' },
      { url: 'https://example.org/other', timestamp: '2026-11-10T11:00:00Z' },
    ])),
  })
  await page.getByRole('button', { name: '검사 없이 계속', exact: true }).click()
  await page.getByRole('button', { name: '나중에', exact: true }).click()
  await page.getByRole('button', { name: '분석', exact: true }).click()
  await page.getByRole('tab', { name: '기간 비교', exact: true }).click()
  await page.getByText('사이트 순위와 점유율', { exact: true }).click()
  const row = page.getByRole('region', { name: '사이트 비교', exact: true }).getByRole('row').filter({ hasText: domain })
  for (const width of [390, 768, 1440, 1920]) {
    await page.setViewportSize({ width, height: 1000 })
    await expect.poll(() => row.evaluate(element => getComputedStyle(element).display)).toBe(width <= 900 ? 'grid' : 'table-row')
    expect(await row.locator('th, td').allTextContents()).toEqual([
      domain, '양쪽 관찰', 'A 1 · B 1', '0', 'A 2 · B 1', '+1', 'A 66.7% · B 100.0%', '-33.3%p',
    ])
    expect(await row.evaluate(element => Array.from(element.querySelectorAll('th, td'))
      .every(cell => cell.scrollWidth <= cell.clientWidth + 1))).toBe(true)
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
    await page.screenshot({ path: info.outputPath(`comparison-${width}.png`), fullPage: true })
  }
})
