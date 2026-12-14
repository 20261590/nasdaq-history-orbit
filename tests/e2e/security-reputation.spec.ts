import { createHash } from 'node:crypto'
import { expect, test } from '@playwright/test'
import type { Page } from '@playwright/test'

const key = 'SYNTHETIC_SAFE_BROWSING_DEPLOYMENT_KEY_742'
const secret = 'SYNTHETIC_PRIVATE_QUERY_742'
const records = [
  { url: `https://example.com/bad?access_token=${secret}`, timestamp: '2026-11-10T09:00:00Z' },
  { url: 'https://example.org/clear', timestamp: '2026-11-10T09:01:00Z' },
  { url: 'https://example.net/collision', timestamp: '2026-11-10T09:02:00Z' },
  { url: `https://example.com/bad?access_token=${secret}`, timestamp: '2026-11-10T09:03:00Z' },
]
const digest = (expression: string) => createHash('sha256').update(expression).digest()
const threatHash = digest(`example.com/bad?access_token=${secret}`)
const collisionHash = Buffer.from(digest('example.net/collision'))
collisionHash[31] = (collisionHash[31] ?? 0) ^ 1
const protoVarint = (input: number) => {
  const bytes: number[] = []
  let value = input
  do {
    const next = value & 0x7f
    value = Math.floor(value / 128)
    bytes.push(value === 0 ? next : next | 0x80)
  } while (value !== 0)
  return Buffer.from(bytes)
}
const protoBytes = (field: number, value: Buffer) =>
  Buffer.concat([protoVarint((field << 3) | 2), protoVarint(value.length), value])
const protoEnum = (field: number, value: number) =>
  Buffer.concat([protoVarint(field << 3), protoVarint(value)])
const hashSearchResponse = (hashes: readonly Buffer[], durationSeconds: number) => Buffer.concat([
  ...hashes.map(hash => protoBytes(1, Buffer.concat([
    protoBytes(1, hash), protoBytes(2, protoEnum(1, 1)),
  ]))),
  protoBytes(2, protoEnum(1, durationSeconds)),
])

async function openSecurity(page: Page, input: unknown = records) {
  await page.goto('/')
  await page.getByTestId('file-upload').setInputFiles({
    name: 'synthetic-reputation.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(input)),
  })
  await page.getByRole('button', { name: '나중에', exact: true }).click()
  await page.getByRole('button', { name: '보안', exact: true }).click()
  return page.getByRole('region', { name: 'Google 위험 검사' })
}
async function allowLookup(page: Page, panel: ReturnType<Page['getByRole']>) {
  await expect(page.getByLabel('개인 Safe Browsing API 키', { exact: true })).toHaveCount(0)
  await expect(page.getByTestId('safe-browsing-key-status')).toContainText('배포 키 사용 가능')
  await panel.getByRole('button', { name: '위험 검사', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Google 위험 검사' })).toBeVisible()
  await page.getByRole('button', { name: '동의하고 시작', exact: true }).click()
}
async function showResults(panel: ReturnType<Page['getByRole']>) {
  const toggle = panel.getByRole('button', { name: '검사 결과 상세', exact: true })
  await expect(toggle).toBeVisible()
  await toggle.click()
}
async function mockGoogle(page: Page, duration = '600s', status = 200) {
  const calls: string[] = []
  await page.route('https://safebrowsing.googleapis.com/**', async route => {
    const url = new URL(route.request().url())
    expect(route.request().headers()['x-goog-api-key']).toBe(key)
    calls.push(url.href)
    const prefixes = url.searchParams.getAll('hashPrefixes').map(value => Buffer.from(value, 'base64'))
    const fullHashes = [threatHash, collisionHash].filter(hash =>
      prefixes.some(prefix => prefix.equals(hash.subarray(0, 4))))
    const seconds = Number.parseInt(duration, 10)
    await route.fulfill(status === 200
      ? { status, body: hashSearchResponse(fullHashes, seconds), contentType: 'application/x-protobuf' }
      : { status, json: { error: { code: status } } })
  })
  return calls
}

test('deployment key needs no personal input while consent gates requests and exact hashes reject collisions', async ({ page }) => {
  const captured: string[] = []
  page.on('console', event => captured.push(event.text()))
  page.on('pageerror', error => captured.push(error.message))
  page.on('request', request => captured.push(request.url(), request.postData() ?? ''))
  const calls = await mockGoogle(page)
  const panel = await openSecurity(page)
  await expect(page.getByTestId('total-visits')).toHaveText('4회')
  await expect(panel.getByRole('button', { name: '위험 검사', exact: true })).toBeEnabled()
  expect(calls).toEqual([])
  await allowLookup(page, panel)
  await showResults(panel)
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(1)
  await expect(panel.locator('[data-reputation-status="NO_KNOWN_THREAT"]')).toHaveCount(2)
  await expect(panel.locator('[data-reputation-status="CHECK_FAILED"]')).toHaveCount(0)
  await panel.getByText('검사 방식과 개인정보', { exact: true }).click()
  await expect(panel.getByRole('link', { name: 'Advisory provided by Google' })).toBeVisible()
  for (const value of calls) {
    const request = new URL(value)
    expect(request.pathname).toBe('/v5/hashes:search')
    expect(request.searchParams.has('alt')).toBe(false)
    expect(request.searchParams.has('key')).toBe(false)
    for (const prefix of request.searchParams.getAll('hashPrefixes')) expect(Buffer.from(prefix, 'base64')).toHaveLength(4)
  }
  const firstRequestCount = calls.length
  await panel.getByRole('button', { name: '위험 검사', exact: true }).click()
  await expect(panel.getByRole('button', { name: '위험 검사', exact: true })).toBeEnabled()
  expect(calls).toHaveLength(firstRequestCount)
  const dom = await page.locator('html').evaluate(element => element.outerHTML)
  for (const value of [key, secret, records[0].url]) {
    expect(dom).not.toContain(value)
    expect(captured.join('\n')).not.toContain(value)
  }
  expect(await page.evaluate(async () => ({
    local: localStorage.length, session: sessionStorage.length, cookies: document.cookie, databases: (await indexedDB.databases()).length,
  }))).toEqual({ local: 0, session: 0, cookies: '', databases: 0 })
  await panel.getByRole('button', { name: '동의 철회 및 검사 결과 삭제' }).click()
  await expect(panel.getByRole('button', { name: '검사 결과 상세' })).toHaveCount(0)
})

test('upload opens only location consent and leaves the threat check to the security panel', async ({ page }) => {
  const calls = await mockGoogle(page)
  await page.goto('/')
  await page.getByTestId('file-upload').setInputFiles({
    name: 'synthetic-reputation.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(records)),
  })
  const locationPrompt = page.getByRole('dialog', { name: '사이트 위치 표시' })
  await expect(locationPrompt).toBeVisible()
  await expect(page.getByRole('dialog')).toHaveCount(1)
  await expect(page.getByRole('dialog', { name: 'Google 위험 검사' })).toHaveCount(0)
  await expect(page.getByTestId('total-visits')).toHaveText('4회')
  expect(calls).toEqual([])
  await locationPrompt.getByRole('button', { name: '나중에', exact: true }).click()
  await expect(page.getByTestId('reputation-status')).toHaveText('위험 검사 안 함')
  await expect(page.getByTestId('current-threat')).toHaveCount(0)
  await page.getByRole('button', { name: '보안', exact: true }).click()
  const panel = page.getByRole('region', { name: 'Google 위험 검사' })
  await allowLookup(page, panel)
  await expect(page.getByTestId('reputation-status')).toHaveText('위협 1건')
  expect(calls.length).toBeGreaterThan(0)
  await page.getByRole('button', { name: '탐색', exact: true }).click()
  await expect(page.getByTestId('current-domain')).toHaveText('example.com')
  await expect(page.getByTestId('current-threat')).toHaveText('⚠ 알려진 위협 정보 일치')
  await page.getByRole('button', { name: '보안', exact: true }).click()
  await showResults(panel)
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(1)
})

test('the threat check sends nothing until it is started from the security panel', async ({ page }) => {
  const calls = await mockGoogle(page)
  const panel = await openSecurity(page)
  await expect(page.getByTestId('reputation-status')).toHaveText('위험 검사 안 함')
  await expect(page.getByTestId('current-threat')).toHaveCount(0)
  expect(calls).toEqual([])
  await allowLookup(page, panel)
  await expect(page.getByTestId('reputation-status')).toHaveText('위협 1건')
})

test('the demo loads locally without a Google threat prompt or external request', async ({ page }) => {
  const calls = await mockGoogle(page)
  await page.goto('/')
  await page.getByRole('button', { name: /예제 데이터로 둘러보기/ }).click()
  await expect(page.getByTestId('total-visits')).toHaveText('420회')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('reputation-status')).toHaveText('위험 검사 안 함')
  expect(calls).toEqual([])
})

test('Google permission failure never appears as a threat miss', async ({ page }) => {
  await mockGoogle(page, '600s', 403)
  const panel = await openSecurity(page, records.slice(0, 1))
  await allowLookup(page, panel)
  await showResults(panel)
  await expect(panel.locator('[data-reputation-status="CHECK_FAILED"]')).toHaveCount(1)
  await expect(panel.locator('[data-reputation-status="NO_KNOWN_THREAT"]')).toHaveCount(0)
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(0)
  await expect(panel).toContainText('0 / 1')
  await expect(panel).toContainText('Google 확인에 성공한 URL이 없습니다. 실패 결과는 안전으로 처리하지 않았습니다.')
  await expect(panel).toContainText('FORBIDDEN')
  await expect(panel).toContainText('HTTP 403')
  await expect(panel).toContainText('API 사용 설정·웹사이트 제한')
})

test('expired evidence becomes stale without automatic requests and explicit recheck refreshes it', async ({ page }) => {
  const calls = await mockGoogle(page, '2s')
  const panel = await openSecurity(page, records.slice(0, 1))
  await allowLookup(page, panel)
  await showResults(panel)
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(1)
  const firstRequestCount = calls.length
  await expect(panel.locator('[data-reputation-status="STALE"]')).toHaveCount(1)
  expect(calls).toHaveLength(firstRequestCount)
  await expect(panel.locator('[data-reputation-status="STALE"]')).not.toContainText('위험 가능성:')
  await panel.getByRole('button', { name: '재검사', exact: true }).click()
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(1)
  expect(calls).toHaveLength(firstRequestCount * 2)
})

test('analysis exclusion removes the URL from reputation targets and Share aggregates', async ({ page }) => {
  const calls = await mockGoogle(page)
  const panel = await openSecurity(page, records.slice(0, 3))
  await page.getByRole('button', { name: '상세 보기', exact: true }).click()
  await page.getByRole('combobox', { name: '탐지 종류', exact: true }).selectOption('authentication')
  await page.getByRole('checkbox', { name: '분석에서 제외', exact: true }).check()
  await allowLookup(page, panel)
  await showResults(panel)
  await expect(panel.locator('[data-reputation-status="NO_KNOWN_THREAT"]')).toHaveCount(2)
  await expect(panel.locator('[data-reputation-status="KNOWN_THREAT"]')).toHaveCount(0)
  const forbidden = threatHash.subarray(0, 4)
  for (const request of calls) for (const prefix of new URL(request).searchParams.getAll('hashPrefixes')) {
    expect(Buffer.from(prefix, 'base64').equals(forbidden)).toBe(false)
  }
  await page.getByRole('banner').getByRole('button', { name: '결과 공유', exact: true }).click()
  const share = page.getByRole('dialog', { name: '나의 궤도 공유' })
  await expect(share.getByLabel('압축 공유 URL')).toHaveValue(/#v=1&d=/)
  await expect(share.locator('.share-kpi').first()).toContainText('2건')
})
