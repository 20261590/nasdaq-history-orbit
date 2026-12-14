import { devices, expect, test } from '@playwright/test'

test('workspace navigation preserves timeline, filters and globe state', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /예제 데이터로 둘러보기/ }).click()
  const globe = page.getByTestId('globe')
  const slider = page.getByRole('slider', { name: '방문 타임라인' })
  await expect(page.getByRole('combobox', { name: '재생 속도' })).toHaveValue('2')
  await page.getByRole('button', { name: '필터', exact: true }).click()
  const drawer = page.getByRole('complementary', { name: '탐색 상세' })
  await drawer.getByLabel('시작일', { exact: true }).fill('2025-03-05')
  await page.getByRole('button', { name: '탐색 상세 닫기' }).click()
  await slider.fill('1')
  await expect.poll(async () => Number(await globe.getAttribute('data-camera-radius'))).toBeLessThan(180)
  const markerMinimum = Number(await globe.getAttribute('data-marker-min-px'))
  const markerMaximum = Number(await globe.getAttribute('data-marker-max-px'))
  expect(markerMinimum).toBeGreaterThanOrEqual(3)
  expect(markerMaximum).toBeLessThanOrEqual(7)

  await page.getByRole('button', { name: '분석', exact: true }).click()
  await expect(page.getByRole('heading', { name: '분석', exact: true })).toBeVisible()
  await expect(page.locator('.analytics-view').getByLabel('시작일', { exact: true })).toHaveValue('2025-03-05')
  await page.getByRole('button', { name: '보안', exact: true }).click()
  await expect(page.getByRole('heading', { name: '보안', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '탐색', exact: true }).click()
  await expect(slider).toHaveValue('1')
  await page.getByRole('button', { name: '필터', exact: true }).click()
  await expect(drawer.getByLabel('시작일')).toHaveValue('2025-03-05')
})

test('upload combines external consent while later settings remain independently accessible', async ({ page }) => {
  const external: string[] = []
  page.on('request', request => {
    if (/dns\.google|get\.geojs|safebrowsing\.googleapis/.test(request.url())) external.push(request.url())
  })
  await page.goto('/')
  await page.getByTestId('file-upload').setInputFiles({
    name: 'consent.json', mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify([{ url: 'https://example.com/path', timestamp: '2026-11-10T09:00:00Z' }])),
  })
  const locationButton = page.getByRole('button', { name: '위치 설정', exact: true })
  const combinedDialog = page.getByRole('dialog', { name: '외부 조회 동의' })
  await expect(combinedDialog).toBeVisible()
  await expect(combinedDialog).toContainText('Google DNS')
  await expect(combinedDialog).toContainText('Google Safe Browsing')
  await expect(page.getByRole('dialog')).toHaveCount(1)
  expect(external).toEqual([])
  await combinedDialog.getByRole('button', { name: '외부 조회 없이 계속' }).click()

  const locationDialog = page.getByRole('dialog', { name: '사이트 위치 표시' })
  await expect(locationDialog).not.toBeVisible()
  await locationButton.click()
  await expect(locationDialog).toBeVisible()
  await expect(locationDialog).toContainText('외부 서비스를 사용합니다')
  await locationDialog.getByText('자세히 보기', { exact: true }).click()
  await expect(locationDialog).toContainText('Google DNS에 hostname')
  expect(external).toEqual([])
  await page.getByRole('button', { name: '위치 안내 닫기' }).click()
  await expect(locationButton).toBeFocused()

  await page.getByRole('button', { name: '보안', exact: true }).click()
  await page.getByRole('button', { name: '위험 검사', exact: true }).click()
  const safeDialog = page.getByRole('dialog', { name: 'Google 위험 검사' })
  await expect(safeDialog).toBeVisible()
  await expect(safeDialog).toContainText('해시 일부를 Google에 전송')
  await safeDialog.getByText('자세히 보기', { exact: true }).click()
  await expect(safeDialog).toContainText('SHA-256 해시 접두사 4바이트')
  expect(external).toEqual([])
  await page.getByRole('button', { name: '위험 검사 안내 닫기' }).click()

  await page.getByRole('button', { name: '밝은 테마' }).click()
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light')
  await expect(page.getByRole('button', { name: '어두운 테마' })).toBeVisible()
})

test.describe('mobile high-density workspace', () => {
  const phone = devices['iPhone 14']
  test.use({
    viewport: phone.viewport, deviceScaleFactor: phone.deviceScaleFactor,
    isMobile: phone.isMobile, hasTouch: phone.hasTouch, userAgent: phone.userAgent,
  })
  test('avoids horizontal overflow and keeps primary controls touch sized', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('button', { name: /예제 데이터로 둘러보기/ }).click()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
    for (const control of ['탐색', '분석', '보안', '결과 공유']) {
      const box = await page.getByRole('button', { name: control, exact: true }).first().boundingBox()
      expect(box?.height).toBeGreaterThanOrEqual(44)
    }
    const markerMaximum = Number(await page.getByTestId('globe').getAttribute('data-marker-max-px'))
    expect(markerMaximum).toBeLessThanOrEqual(7)
  })
})
