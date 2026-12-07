import { expect, test } from '@playwright/test'
import { writeFile } from 'node:fs/promises'

test('real providers connect uploaded visits to globe and local playback', async ({ page }) => {
  const providers: { url: string; status: number }[] = []
  page.on('response', response => { if (/dns\.google|get\.geojs/.test(response.url())) providers.push({ url: response.url(), status: response.status() }) })
  await page.goto('/')
  await page.getByTestId('file-upload').setInputFiles('tests/fixtures/history.json')
  await page.getByRole('button', { name: '검사 없이 계속', exact: true }).click()
  await expect(page.getByTestId('total-visits')).toHaveText('6회')
  await expect(page.getByRole('dialog', { name: '사이트 위치 표시' })).toBeVisible()
  await page.getByRole('button', { name: '동의하고 시작' }).click()
  await expect(page.getByRole('button', { name: '조회 취소' })).toBeHidden({ timeout: 100_000 })
  await expect(page.getByTestId('globe')).not.toHaveAttribute('data-markers', '0')
  await expect(page.getByText(/성공 \d+ · 실패 \d+/)).toBeVisible()
  await page.getByRole('button', { name: '위치 안내 닫기' }).click()
  await page.getByRole('button', { name: '재생', exact: true }).click()
  await expect(page.getByRole('slider', { name: '방문 타임라인' })).not.toHaveValue('0')
  await page.getByRole('button', { name: '일시정지', exact: true }).click()
  await page.getByRole('button', { name: '사이트', exact: true }).click()
  await page.getByRole('button', { name: /01.*github.com/ }).click()
  await page.screenshot({ path: 'docs/evidence/live-analysis.png', fullPage: true })
  await writeFile('docs/evidence/live-flow.json', JSON.stringify({
    status: 'PASS', providers, markers: await page.getByTestId('globe').getAttribute('data-markers'),
  }, null, 2))
})
