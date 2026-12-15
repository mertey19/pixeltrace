import { expect, test, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Engine, initSync } from '../src/wasm/pixeltrace.js'
import { fmt, hex, type View } from '../src/protocol'

const read = (path: string) => readFileSync(resolve(path))
initSync({ module: new Uint8Array(read('src/wasm/pixeltrace_bg.wasm')) })
const engine = new Engine(read('programs/harbor.elf'), read('programs/harbor.json').toString())
engine.run(100000, 0xffffffff, 0xffffffff, false)
const full: View = JSON.parse(engine.view(8255, 0))
const first = full.writes[0],
  last = full.writes[1]
const baseline = engine.frame()
const raw = read('programs/harbor.bin')
const palette = read('programs/palette.bin')
const changed = raw.reduce((n, v, i) => n + Number(v !== baseline[i]), 0)
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true })
const event = (page: Page) => page.getByLabel('Event number')
async function pixel(page: Page, x: number, y: number, label = 'Framebuffer') {
  const canvas = page.locator('canvas[aria-label="' + label + '"]')
  const bounds = (await canvas.boundingBox())!
  await page.mouse.click(
    bounds.x + ((x + 0.5) * bounds.width) / 128,
    bounds.y + ((y + 0.5) * bounds.height) / 96,
  )
  await page.mouse.move(1, 1)
}
async function frameEquals(page: Page, frame: Uint8Array, label = 'Framebuffer') {
  const expected = Buffer.alloc(128 * 96 * 4)
  frame.forEach((v, i) => {
    palette.copy(expected, i * 4, v * 3, v * 3 + 3)
    expected[i * 4 + 3] = 255
  })
  const pixels = await page
    .locator('canvas[aria-label="' + label + '"]')
    .evaluate((el: HTMLCanvasElement) =>
      Array.from(el.getContext('2d')!.getImageData(0, 0, 128, 96).data),
    )
  const digest = (data: Buffer) => createHash('sha256').update(data).digest('hex')
  expect(digest(Buffer.from(pixels))).toBe(digest(expected))
}
async function patch(page: Page) {
  const input = page.getByLabel('RAM value')
  await expect(input).toHaveValue('127')
  await input.fill('128')
  await button(page, 'Fork & run').click()
  await expect(page.getByRole('heading', { name: 'Compare branches' })).toBeVisible({ timeout: 12000 })
}

const url = pathToFileURL(resolve('dist/PixelTrace.html')).href
async function open(page: Page) {
  page.on('pageerror', (e) => {
    throw e
  })
  await page.context().setOffline(true)
  await page.goto(url)
  await expect(page.locator('.status')).toHaveText('EBREAK')
  await page.evaluate(() => document.fonts.ready)
}
test('offline boot', async ({ page }) => {
  await open(page)
  await frameEquals(page, baseline)
  await page.screenshot({ path: 'docs/images/debugger.png' })
  await expect(page.getByTestId('write')).toHaveCount(2)
})

test('pixel history, exact jump, stride read, rewind, fork and compare', async ({ page }) => {
  await open(page)
  await pixel(page, 0, 0)
  await expect(page.getByTestId('write')).toHaveCount(1)
  await pixel(page, 63, 64)
  const rows = page.getByTestId('write')
  await expect(rows).toHaveCount(2)
  for (const [index, entry] of full.writes.entries()) {
    const row = rows.nth(index)
    await expect(row).toContainText('#' + fmt(entry.id))
    await expect(row).toContainText(hex(entry.pc))
    await expect(row).toContainText(entry.asm)
    await expect(row).toContainText('harbor.c:' + entry.line)
    await expect(row.locator('.swatch')).toHaveText([String(entry.old), String(entry.value)])
  }
  await expect(rows.first()).toContainText('(127, 64)')
  await expect(rows.last()).toContainText('(0, 65)')
  await rows.first().click()
  await expect(event(page)).toHaveValue(fmt(first.id))
  await expect(rows).toHaveCount(1)
  await button(page, 'Back').click()
  await expect(rows).toHaveCount(0)
  await button(page, 'Last event').click()
  await expect(rows).toHaveCount(2)
  await rows.last().click()
  await expect(event(page)).toHaveValue(fmt(last.id))
  await expect(page.locator('.asm-row.current')).toContainText(hex(last.pc))
  await expect(page.locator('.source-row.current')).toContainText('framebuffer[row + x]')
  await page.mouse.move(1, 1)
  await page.screenshot({ path: 'docs/images/history.png' })
  await button(page, 'Find stride read').click()
  await expect(event(page)).toHaveValue(String(full.read!.id))
  await expect(page.locator('.asm-row.current')).toContainText('lw')
  await expect(page.locator('.source-row.current')).toContainText('pitch = stride')
  await button(page, 'Before load').click()
  await expect(event(page)).toHaveValue(String(full.read!.id - 1))
  await expect(page.locator('.mem-grid .selected')).toHaveText(['7F', '00', '00', '00'])
  await page.screenshot({ path: 'docs/images/ram.png' })
  await patch(page)
  await expect(page.getByTestId('changed')).toHaveText(fmt(changed) + ' pixels changed')
  await expect(page.locator('.metrics dd')).toHaveText([
    '12,288',
    '12,193',
    '95',
    '95',
    '12,288',
    '12,288',
    '0',
    '0',
  ])
  await frameEquals(page, baseline, 'Original')
  await frameEquals(page, raw, 'Experiment')
  await page.mouse.move(1, 1)
  await page.screenshot({ path: 'docs/images/comparison.png' })
  await button(page, 'Pixel diff').click()
  await expect(page.getByText('Changed pixels in pink')).toBeVisible()
  const i = raw.findIndex((v, j) => v !== baseline[j])
  const diff = await page
    .locator('canvas[aria-label=Experiment]')
    .evaluate(
      (el: HTMLCanvasElement, p) =>
        Array.from(el.getContext('2d')!.getImageData(p % 128, Math.floor(p / 128), 1, 1).data),
      i,
    )
  expect(diff).toEqual([255, 93, 128, 255])
  await button(page, 'Debugger').click()
  await expect(rows).toHaveCount(1)
  await expect(rows).toContainText('(63, 64)')
  await page.getByLabel('Branch', { exact: true }).selectOption('Original')
  await expect(rows).toHaveCount(2)
  await frameEquals(page, baseline)
})

test('after the load a RAM patch is too late', async ({ page }) => {
  await open(page)
  await button(page, 'Find stride read').click()
  await expect(button(page, 'Before load')).toBeVisible()
  await button(page, 'RAM').click()
  await patch(page)
  await expect(page.getByTestId('changed')).toHaveText('0 pixels changed')
  await frameEquals(page, baseline, 'Original')
  await frameEquals(page, baseline, 'Experiment')
})

test('pause, step, back, seek, breakpoint, watchpoint, register drawer and repeat program', async ({
  page,
}) => {
  await open(page)
  await button(page, 'Reset').click()
  await expect(event(page)).toHaveValue('0')
  await button(page, 'Step').click()
  await expect(event(page)).toHaveValue('1')
  await button(page, 'Registers').click()
  await expect(page.locator('.registers > div')).toHaveCount(32)
  await page.keyboard.press('ArrowLeft')
  await expect(event(page)).toHaveValue('0')
  await button(page, 'Registers').click()
  const brk = button(page, 'Breakpoint at ' + hex(full.read!.pc))
  await brk.click()
  await expect(brk).toHaveAttribute('aria-pressed', 'true')
  await button(page, 'Run').click()
  await expect(page.locator('.status')).toHaveText('Breakpoint')
  await expect(event(page)).toHaveValue(String(full.read!.id - 1))
  await brk.click()
  await button(page, 'Watchpoint').click()
  await button(page, 'Run').click()
  await button(page, 'Pause').click()
  await expect(page.locator('.status')).toHaveText('Paused')
  await button(page, 'Run').click()
  await expect(page.locator('.status')).toHaveText('Watchpoint')
  await expect(event(page)).toHaveValue(fmt(first.id))
  await button(page, 'Run').click()
  await expect(event(page)).toHaveValue(fmt(last.id))
  await page.getByLabel('Execution timeline').press('Home')
  await expect(event(page)).toHaveValue('0')
  await page.getByLabel('Program').selectOption('repeat')
  await expect(page.locator('.status')).toHaveText('EBREAK')
  await expect(page.locator('.screen-panel > .coordinates')).toContainText('(42, 17)')
  await expect(page.getByTestId('write')).toHaveCount(2)
  await expect(page.getByTestId('write').last().locator('.swatch')).toHaveText(['255', '255'])
})

test('enlarged canvas and a byte edit at a halt survive undo and replay', async ({ page }) => {
  await open(page)
  await button(page, 'Pixel grid').click()
  await button(page, 'Enlarge framebuffer').click()
  await expect(page.locator('.zoom .bitmap')).toHaveClass(/grid-on/)
  await pixel(page, 127, 95, 'Enlarged framebuffer')
  await button(page, 'Close enlarged view').click()
  await expect(page.locator('.empty')).toBeVisible()
  await button(page, 'RAM').click()
  await button(page, 'Pixel').click()
  const address = page.getByLabel('RAM address')
  const value = page.getByLabel('RAM value')
  await expect(address).toHaveValue('0x12FFF')
  await expect(value).toHaveValue('0')
  await page.getByLabel('Width').selectOption('4')
  await expect(button(page, 'Fork & run')).toBeDisabled()
  await page.getByLabel('Width').selectOption('1')
  await value.fill('256')
  await expect(button(page, 'Fork & run')).toBeDisabled()
  await value.fill('0xff')
  await button(page, 'Fork & run').click()
  await expect(page.getByTestId('changed')).toHaveText('1 pixel changed')
  await expect(page.locator('.result').last().locator('dd').first()).toHaveText('12,288')
  await button(page, 'Debugger').click()
  const pos = page.locator('.screen-panel > .coordinates')
  await expect(pos).toContainText('Index 255')
  await expect(page.locator('.empty')).toBeVisible()
  await button(page, 'Back').click()
  await expect(pos).toContainText('Index 0')
  await button(page, 'Step').click()
  await expect(pos).toContainText('Index 255')
  await button(page, 'Reset').click()
  await button(page, 'Run').click()
  await expect(page.locator('.status')).toHaveText('EBREAK')
  await expect(pos).toContainText('Index 255')
})

test('guide follows the selected event and recovers from a different pixel', async ({ page }) => {
  await open(page)
  const guide = page.locator('aside.guide')
  await button(page, 'Guided demo').click()
  await expect(guide).toContainText(`${last.id - first.id} instructions apart`)
  await pixel(page, 127, 95)
  await button(page, 'Return to (63, 64)').click()
  await expect(guide).toContainText('Write history')
  await page.getByTestId('write').first().click()
  await expect(guide).toContainText('Find stride read')
  await expect(guide).toContainText(`wrote ${first.value} to ${hex(first.addr)}`)
  await button(page, 'Find stride read').click()
  await expect(guide).toContainText(`already read ${full.read!.value}`)
  await expect(page.locator('.read-notice')).toContainText('stride at 0x8000')
  await button(page, 'Back').click()
  await expect(guide).toContainText('next instruction reads it')
  await button(page, 'RAM').click()
  await expect(guide).toContainText('Set Value to 128')
  await button(page, 'Exit guide').click()
  await expect(guide).not.toBeAttached()
  await expect(event(page)).toHaveValue(String(full.read!.id - 1))
})

test.describe('high DPI and narrow screens', () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 720 } })
  test('pixel selection after resize and in the guided demo', async ({ page }) => {
    await open(page)
    await page.screenshot({ path: 'test-results/compact.png', scale: 'css' })
    await pixel(page, 127, 95)
    await expect(page.locator('.empty')).toContainText('No CPU writes')
    await expect(page.locator('.screen-panel > .coordinates')).toContainText('(127, 95)')
    await page.setViewportSize({ width: 390, height: 844 })
    await pixel(page, 13, 29)
    await expect(page.locator('.screen-panel > .coordinates')).toContainText('(13, 29)')
    await button(page, 'Guided demo').click()
    await pixel(page, 63, 64)
    await expect(page.locator('.guide')).toContainText('Write history')
    await page.screenshot({ path: 'test-results/mobile.png', scale: 'css', fullPage: true })
    await page.getByTestId('write').last().click()
    await button(page, 'Find stride read').click()
    await button(page, 'Before load').click()
    await expect(page.locator('.guide')).toContainText('Set Value to 128')
    await page.screenshot({ path: 'test-results/mobile-ram.png', scale: 'css', fullPage: true })
    await patch(page)
    await expect(page.locator('.guide')).toContainText('Every pixel was written once')
    await page.screenshot({ path: 'test-results/mobile-compare.png', scale: 'css', fullPage: true })
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(390)
  })
})
