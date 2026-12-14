import { expect, test } from '@playwright/test'

test('presentation tells the project story with real components and keyboard navigation', async ({ page }) => {
  const errors: string[] = []
  const externalRequests: string[] = []
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('request', request => {
    if (!request.url().startsWith('http://127.0.0.1:5173')) externalRequests.push(request.url())
  })

  await page.goto('/presentation.html')
  await expect(page.getByRole('heading', { name: /Browser History/ })).toBeVisible()
  await expect(page.getByText('HISTORY ORBIT · 2026')).toBeVisible()

  await page.getByRole('link', { name: '4. Visualization' }).click()
  await expect(page).toHaveURL(/#visualization$/)
  await expect(page.getByTestId('presentation-globe')).toContainText('SYNTHETIC DATA · 420 EVENTS')
  await expect(page.getByTestId('presentation-globe').locator('canvas')).toBeVisible()

  await page.getByRole('link', { name: '6. Demo' }).click()
  await expect(page.getByTestId('presentation-analytics')).toBeVisible()
  await page.getByRole('tab', { name: '요일' }).click()
  await expect(page.getByRole('tab', { name: '요일' })).toHaveAttribute('aria-selected', 'true')

  await page.locator('body').press('End')
  await expect(page).toHaveURL(/#conclusion$/)
  await expect(page.getByRole('heading', { name: /Every visit leaves a trace/ })).toBeVisible()
  await page.locator('body').press('Home')
  await expect(page).toHaveURL(/#intro$/)

  expect(externalRequests).toEqual([])
  expect(errors).toEqual([])
})

test('presentation remains readable on a mobile viewport and with reduced motion', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/presentation.html#demo')
  await expect(page.getByTestId('presentation-analytics')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true)
})
