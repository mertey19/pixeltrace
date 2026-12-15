import { preview } from 'vite'
import { chromium } from '@playwright/test'
import { existsSync } from 'node:fs'
import assert from 'node:assert/strict'
const server = await preview({ base: '/pixeltrace/', preview: { host: '127.0.0.1', port: 0 } })
try {
  const browser = await chromium.launch({
    channel: existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined,
  })
  try {
    const page = await browser.newPage()
    const root = new URL('/pixeltrace/', server.resolvedUrls.local[0]).href
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.on('response', (res) => {
      if (
        !res.ok() ||
        (!res.url().startsWith(root) && !res.url().startsWith('blob:' + new URL(root).origin + '/'))
      )
        errors.push(res.url())
    })
    await page.goto(root)
    await page.getByText('EBREAK', { exact: true }).waitFor({ timeout: 12000 })
    assert.equal(await page.getByTestId('write').count(), 2)
    await page.getByTestId('write').last().click()
    await page.locator('.asm-row.current').waitFor()
    assert.deepEqual(errors, [])
    console.log('Static /pixeltrace/ build loaded the worker and followed a store.')
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
