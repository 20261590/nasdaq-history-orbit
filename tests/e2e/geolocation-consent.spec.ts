import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const historyFor = (hostname: string) => [{ url: `https://${hostname}/private`, timestamp: '2026-11-10T09:00:00Z' }]
const consentDialog = (page: Page) => page.getByRole('dialog', { name: '외부 조회 동의' })
const locationDialog = (page: Page) => page.getByRole('dialog', { name: '사이트 위치 표시' })

async function upload(page: Page, records: unknown = historyFor('example.com')) {
  await page.getByTestId('file-upload').setInputFiles({
    name: 'history.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(records)),
  })
}

async function wire(page: Page) {
  const requests: string[] = []
  page.on('request', request => {
    if (/dns\.google|get\.geojs|safebrowsing\.googleapis/u.test(request.url())) requests.push(request.url())
  })
  await page.route('https://dns.google/**', route => {
    const query = new URL(route.request().url()).searchParams
    return route.fulfill({ json: { Status: 0, Answer: query.get('type') === 'A' ? [{ name: query.get('name'), type: 1, data: '8.8.8.8' }] : [] } })
  })
  await page.route('https://get.geojs.io/**', route => route.fulfill({ json: {
    ip: '8.8.8.8', country: 'United States', country_code: 'US', latitude: 37, longitude: -122,
  } }))
  await page.route('https://safebrowsing.googleapis.com/**', route => route.fulfill({
    body: '', contentType: 'application/x-protobuf',
  }))
  return requests
}

test('first real upload prompts automatically and starts lookup with one acceptance', async ({ page }) => {
  const requests = await wire(page)
  await page.goto('/')
  await upload(page)
  await expect(consentDialog(page)).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  expect(requests).toEqual([])
  await consentDialog(page).getByRole('button', { name: '동의하고 시작' }).click()
  await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '1')
  await expect(locationDialog(page).getByRole('status')).toContainText('성공 1')
  expect(requests.filter(url => url.includes('dns.google'))).toHaveLength(2)
  expect(requests.filter(url => url.includes('get.geojs'))).toHaveLength(1)
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0])
})

for (const dismissal of ['외부 조회 없이 계속', 'Escape'] as const) {
  test(`${dismissal} leaves local workspaces usable without external requests`, async ({ page }) => {
    const requests = await wire(page)
    await page.goto('/')
    await upload(page)
    await expect(consentDialog(page)).toBeVisible()
    if (dismissal === 'Escape') await page.keyboard.press('Escape')
    else await consentDialog(page).getByRole('button', { name: dismissal }).click()
    await expect(consentDialog(page)).not.toBeVisible()
    for (const name of ['분석', '보안', '탐색']) {
      await page.getByRole('button', { name, exact: true }).click()
    }
    await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '0')
    await page.getByRole('button', { name: '결과 공유' }).click()
    await expect(page.getByRole('dialog', { name: '나의 궤도 공유' })).toBeVisible()
    expect(requests).toEqual([])
  })
}

test('consent survives new analysis, does not repeat on navigation, and expires on reload', async ({ page }) => {
  const requests = await wire(page)
  await page.goto('/')
  await upload(page)
  await consentDialog(page).getByRole('button', { name: '동의하고 시작' }).click()
  await expect(locationDialog(page).getByRole('status')).toContainText('성공 1')
  await locationDialog(page).getByRole('button', { name: '위치 안내 닫기' }).click()
  for (const name of ['분석', '보안', '탐색']) await page.getByRole('button', { name, exact: true }).click()
  await page.getByRole('button', { name: '위치 설정', exact: true }).click()
  await expect(locationDialog(page).getByRole('button', { name: '동의 철회' })).toBeVisible()
  expect(requests.filter(url => /dns\.google|get\.geojs/u.test(url))).toHaveLength(3)
  expect(requests.filter(url => url.includes('safebrowsing'))).toHaveLength(1)
  await locationDialog(page).getByRole('button', { name: '위치 안내 닫기' }).click()
  await page.getByRole('button', { name: '새 분석', exact: true }).click()
  await upload(page, historyFor('wikipedia.org'))
  await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '1')
  await expect(page.getByRole('button', { name: '위치 설정', exact: true })).toBeVisible()
  await expect(consentDialog(page)).not.toBeVisible()
  expect(requests.filter(url => /dns\.google|get\.geojs/u.test(url))).toHaveLength(6)
  expect(requests.filter(url => url.includes('safebrowsing'))).toHaveLength(2)
  await page.reload()
  await upload(page)
  await expect(consentDialog(page)).toBeVisible()
  expect(requests).toHaveLength(8)
})

test('withdrawal stops automatic lookup on the next upload', async ({ page }) => {
  const requests = await wire(page)
  await page.goto('/')
  await upload(page)
  await consentDialog(page).getByRole('button', { name: '동의하고 시작' }).click()
  await expect(locationDialog(page).getByRole('status')).toContainText('성공 1')
  await locationDialog(page).getByRole('button', { name: '동의 철회' }).click()
  await locationDialog(page).getByRole('button', { name: '위치 안내 닫기' }).click()
  await page.getByRole('button', { name: '새 분석', exact: true }).click()
  await upload(page, historyFor('wikipedia.org'))
  await expect(consentDialog(page)).toBeVisible()
  await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '0')
  expect(requests.filter(url => /dns\.google|get\.geojs/u.test(url))).toHaveLength(3)
  expect(requests.filter(url => url.includes('safebrowsing'))).toHaveLength(2)
})

for (const action of ['새 분석', '조회 취소', '동의 철회'] as const) {
  test(`${action} aborts pending lookup and prevents stale markers`, async ({ page }) => {
    await wire(page)
    let release = () => {}
    const gate = new Promise<void>(resolve => { release = resolve })
    let released = () => {}
    const responseFinished = new Promise<void>(resolve => { released = resolve })
    let first = true
    await page.route('https://get.geojs.io/**', async route => {
      if (first) {
        first = false
        await gate
        await route.fulfill({ json: {
          ip: '8.8.8.8', country: 'United States', country_code: 'US', latitude: 37, longitude: -122,
        } })
        released()
      } else await route.fulfill({ json: {
        ip: '8.8.8.8', country: 'United States', country_code: 'US', latitude: 37, longitude: -122,
      } })
    })
    await page.goto('/')
    await upload(page)
    const pending = page.waitForRequest('https://get.geojs.io/**')
    await consentDialog(page).getByRole('button', { name: '동의하고 시작' }).click()
    await pending
    const aborted = page.waitForEvent('requestfailed', {
      predicate: request => request.url().includes('get.geojs.io'),
    })
    if (action === '새 분석') await locationDialog(page).getByRole('button', { name: '위치 안내 닫기' }).click()
    await page.getByRole('button', { name: action, exact: true }).click()
    await aborted
    release()
    await responseFinished
    if (action === '새 분석') {
      await upload(page, historyFor('wikipedia.org'))
      await expect(consentDialog(page)).not.toBeVisible()
      await expect(page.getByTestId('current-domain')).toHaveText('wikipedia.org')
      await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '1')
    } else {
      await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '0')
      await expect(locationDialog(page).getByRole('button', {
        name: action === '동의 철회' ? '동의하고 시작' : '미확인 재시도',
      })).toBeVisible()
    }
  })
}

test('failed automatic lookup waits for an explicit retry', async ({ page }) => {
  const requests = await wire(page)
  let unavailable = true
  await page.route('https://get.geojs.io/**', route => unavailable
    ? route.fulfill({ status: 503 })
    : route.fulfill({ json: {
      ip: '8.8.8.8', country: 'United States', country_code: 'US', latitude: 37, longitude: -122,
    } }))
  await page.goto('/')
  await upload(page)
  await consentDialog(page).getByRole('button', { name: '동의하고 시작' }).click()
  await expect(locationDialog(page).getByRole('status')).toContainText('실패 1')
  await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '0')
  expect(requests.filter(url => url.includes('get.geojs'))).toHaveLength(1)
  unavailable = false
  await locationDialog(page).getByRole('button', { name: '미확인 재시도' }).click()
  await expect(page.getByTestId('globe')).toHaveAttribute('data-markers', '1')
  await expect(locationDialog(page).getByRole('status')).toContainText('성공 1')
  expect(requests.filter(url => url.includes('get.geojs'))).toHaveLength(2)
})

test('invalid and empty uploads do not request consent', async ({ page }) => {
  const requests = await wire(page)
  await page.goto('/')
  for (const records of [[], [{ url: 'file:///private', timestamp: 'bad' }]]) {
    await upload(page, records)
    await expect(page.getByRole('alert')).toBeVisible()
    await expect(consentDialog(page)).not.toBeVisible()
  }
  await page.getByTestId('file-upload').setInputFiles({
    name: 'broken.json', mimeType: 'application/json', buffer: Buffer.from('{broken'),
  })
  await expect(page.getByRole('alert')).toContainText('올바른 JSON이 아닙니다')
  await expect(consentDialog(page)).not.toBeVisible()
  expect(requests).toEqual([])
})

test('demo uses local MOCK without a consent dialog or external requests', async ({ page }) => {
  const requests = await wire(page)
  await page.goto('/')
  await page.getByRole('button', { name: /예제 데이터로 둘러보기/ }).click()
  await expect(page.getByTestId('globe')).not.toHaveAttribute('data-markers', '0')
  await expect(consentDialog(page)).not.toBeVisible()
  await expect(page.getByText('예시 위치', { exact: true })).toBeVisible()
  expect(requests).toEqual([])
})
