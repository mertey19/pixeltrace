import { chromium } from '@playwright/test'
import { existsSync } from 'node:fs'
import { createServer } from 'vite'
import { strict as assert } from 'node:assert'

const server = await createServer({ server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({
  channel:
    process.platform === 'win32' && existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe')
      ? 'chrome'
      : undefined,
})
try {
  const page = await browser.newPage()
  page.on('pageerror', (err) => console.error(err))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })
  await page.goto(server.resolvedUrls.local[0])
  await page.locator('.status').waitFor({ timeout: 15000 })
  assert.equal(await page.locator('.status').innerText(), 'EBREAK')
  assert.equal(await page.getByTestId('write').count(), 2)
  console.log('Vite development server executed the firmware.')
} finally {
  await browser.close()
  await server.close()
}
