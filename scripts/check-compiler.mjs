import { chromium, expect } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { strict as assert } from 'node:assert'
import { Engine, initSync } from '../src/wasm/pixeltrace.js'
const archive = resolve(process.argv[2] ?? '.tools/riscv-wasm-toolchain.tar.gz')
if (!existsSync(archive)) throw Error('Provide the local toolchain archive as the first argument.')
initSync({ module: readFileSync('src/wasm/pixeltrace_bg.wasm') })
const browser = await chromium.launch({
  channel: existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined,
})
try {
  const page = await browser.newPage({ offline: true, viewport: { width: 1440, height: 960 } })
  const network = []
  page.on('request', (req) => {
    if (/^https?:/.test(req.url())) network.push(req.url())
  })
  page.on('pageerror', (e) => console.error(e))
  page.on('console', (m) => {
    if (m.type() === 'error') console.error(m.text())
  })
  const button = (name) => page.getByRole('button', { name, exact: true })
  await page.goto(pathToFileURL(resolve('dist/PixelTrace.html')).href)
  await button('Open ELF or C').click()
  await button('C editor').click()
  await page.getByLabel('Compiler archive').setInputFiles(archive)
  const editor = page.getByLabel('C source')
  const source = `#include <stdint.h>
__attribute__((section(".screen"))) volatile uint8_t framebuffer[128*96];
int main(void) {
  for (unsigned i=0; i<12; i++) framebuffer[i] = (uint8_t)(i*4 + 17);
  return 0;
}`
  await button('Compile C').click()
  const diagnostic = page.locator('.tools [role=alert]')
  await button('Run ELF').or(diagnostic).waitFor({ timeout: 50000 })
  if (await diagnostic.count()) throw Error(await diagnostic.innerText())
  await editor.fill(source)
  await expect(button('Run ELF')).toHaveCount(0)
  await button('Compile C').click()
  await button('Run ELF').or(diagnostic).waitFor({ timeout: 50000 })
  if (await diagnostic.count()) throw Error(await diagnostic.innerText())
  const download = page.waitForEvent('download')
  await button('Save ELF').click()
  const result = await download
  const output = resolve('test-results/compiled.elf')
  await result.saveAs(output)
  const bytes = readFileSync(output)
  assert.deepEqual([...bytes.subarray(0, 6)], [127, 69, 76, 70, 1, 1])
  assert.equal(bytes.readUInt16LE(18), 243)
  const engine = new Engine(bytes, '')
  try {
    assert.equal(engine.run(5000, 0xffffffff, 0xffffffff, false), 'EBREAK')
    assert.deepEqual(
      [...engine.frame().slice(0, 12)],
      Array.from({ length: 12 }, (_, i) => 17 + 4 * i),
    )
    console.log(output, bytes.length, 'bytes', engine.end(), 'events', engine.frame().slice(0, 12))
  } finally {
    engine.free()
  }
  await button('Run ELF').click()
  await page
    .locator('dialog.tools')
    .waitFor({ state: 'detached', timeout: 6000 })
    .catch(async () => {
      throw Error(await page.locator('.tools').innerText())
    })
  await expect(page.locator('.monitor-text')).toContainText('(0, 0)')
  await expect(page.locator('.viewport > .coordinates')).toContainText('Index 17')
  await button('Open ELF or C').click()
  await button('C editor').click()
  await editor.fill('int main( {')
  await button('Compile C').click()
  await diagnostic.waitFor({ timeout: 50000 })
  assert.match(await diagnostic.innerText(), /error/i)
  await expect(button('Run ELF')).toHaveCount(0)
  await button('Close workspace').click()
  await expect(page.locator('.viewport > .coordinates')).toContainText('Index 17')
  assert.deepEqual(network, [])
  console.log('Compiled and executed independent C offline. Invalid C discarded. No network requests.')
} finally {
  await browser.close()
}
