import { expect, test, type Page } from '@playwright/test'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { Engine, initSync } from '../src/wasm/pixeltrace.js'
import { Branches } from '../src/Branches'
import { fmt, hex, MAX_EVENTS, type View } from '../src/protocol'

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
  await expect(page.locator('.viewport > .coordinates')).toContainText('(42, 17)')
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
  const pos = page.locator('.viewport > .coordinates')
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
    await expect(page.locator('.viewport > .coordinates')).toContainText('(127, 95)')
    await page.setViewportSize({ width: 390, height: 844 })
    await pixel(page, 13, 29)
    await expect(page.locator('.viewport > .coordinates')).toContainText('(13, 29)')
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

async function seek(page: Page, time: number) {
  await event(page).fill(String(time))
  await event(page).press('Enter')
  await expect(event(page)).toHaveValue(fmt(time))
}
test('Run crosses a halt exactly at the worker budget', async ({ page }) => {
  await open(page)
  await pixel(page, 127, 95)
  await button(page, 'RAM').click()
  await button(page, 'Pixel').click()
  const value = baseline.at(-1)! ^ 255
  await page.getByLabel('RAM value').fill(String(value))
  await button(page, 'Fork & run').click()
  await button(page, 'Debugger').click()
  for (const offset of [768, 767, 769]) {
    await seek(page, full.end - offset)
    await button(page, 'Run').click()
    await expect(event(page)).toHaveValue(fmt(full.end + 1))
    await expect(page.locator('.status')).toHaveText('EBREAK')
    const expected = baseline.slice()
    expected[expected.length - 1] = value
    await frameEquals(page, expected)
    await expect(page.getByTestId('write')).toHaveCount(0)
  }
})
test('RAM code edit separates live instructions from recorded stores', async ({ page }) => {
  await open(page)
  await button(page, 'RAM').click()
  await page.getByLabel('RAM address').fill(hex(last.pc))
  await button(page, 'Go').click()
  const word = full.code.find((i) => i.pc === last.pc)!.word
  await expect(page.getByLabel('RAM value')).toHaveValue(String(word))
  await page.getByLabel('RAM value').fill('0x00000013')
  await button(page, 'Fork & run').click()
  await button(page, 'Debugger').click()
  const row = page
    .locator('.asm-row')
    .filter({ hasText: hex(last.pc) })
    .filter({ has: page.locator('.address', { hasText: hex(last.pc) }) })
  await expect(row).toContainText('addi')
  await expect(row).toContainText('Modified instruction')
  await expect(row.locator('.loc')).not.toHaveText('L' + last.line)
  await expect(page.locator('.source-row.current')).toHaveCount(0)
  await expect(page.getByTestId('write').last()).toContainText('harbor.c:' + last.line)
  await button(page, 'Back').click()
  await expect(row.locator('.loc')).toHaveText('L' + last.line)
  await button(page, 'Step').click()
  await expect(row).toContainText('Modified instruction')
  await page.getByLabel('Branch', { exact: true }).selectOption('Original')
  await expect(row.locator('.loc')).toHaveText('L' + last.line)
})

test('guide keeps the click target fixed when its hint changes', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await open(page)
  await button(page, 'Guided demo').click()
  await expect(page.locator('aside.guide')).toContainText('Write history')
  const canvas = page.locator('canvas[aria-label="Framebuffer"]')
  const start = await canvas.boundingBox()
  await pixel(page, 13, 29)
  await expect(button(page, 'Return to (63, 64)')).toBeVisible()
  expect(await canvas.boundingBox()).toEqual(start)
  await pixel(page, 63, 64)
  await expect(page.locator('aside.guide')).toContainText('Write history')
})

test('heatmap tracks history and the live patch comparison preserves the experiment', async ({
  page,
}) => {
  await open(page)
  expect(full.stats).toEqual({ writes: 12288, unique: 12193, overlaps: 95, untouched: 95 })
  expect([first.value, last.value]).toEqual([243, 241])
  expect(changed).toBe(9210)
  const heat = button(page, 'Write heatmap')
  await heat.click()
  const counts = page.locator('.heat-key span')
  await expect(counts).toHaveText(['None 95', 'Once 12,098', 'Multiple 95'])
  const bucket = () =>
    page
      .locator('canvas[aria-label=Framebuffer]')
      .evaluate((el: HTMLCanvasElement) =>
        Array.from(el.getContext('2d')!.getImageData(63, 64, 1, 1).data),
      )
  const twice = await bucket()
  await seek(page, first.id)
  const once = await bucket()
  await button(page, 'Reset').click()
  await expect(counts).toHaveText(['None 12,288', 'Once 0', 'Multiple 0'])
  expect(new Set([twice, once, await bucket()].map((v) => String(v))).size).toBe(3)
  await button(page, 'Last event').click()
  await button(page, 'Find stride read').click()
  await button(page, 'Before load').click()
  await patch(page)
  await frameEquals(page, raw, 'Experiment')
  await button(page, 'Debugger').click()
  await heat.click()
  await expect(counts).toHaveText(['None 0', 'Once 12,288', 'Multiple 0'])
  await heat.click()
  const end = Number(await page.getByLabel('Execution timeline').getAttribute('max'))
  await expect(event(page)).toHaveValue(fmt(end))
  // Back completes when the CPU worker publishes the rewound snapshot.
  await button(page, 'Back').click()
  await expect(event(page)).toHaveValue(fmt(end - 1))
  await button(page, 'Patch before vs after').click()
  await expect(page.locator('.timing-diff')).toHaveText([
    'Reference frame',
    '9,210 pixels changed',
    '0 pixels changed',
  ])
  await expect(page.locator('.metrics dd')).toHaveText([
    '127',
    '127',
    '95',
    '128',
    '128',
    '0',
    '128',
    '127',
    '95',
  ])
  await frameEquals(page, baseline, 'Original')
  await frameEquals(page, raw, 'Before load')
  await frameEquals(page, baseline, 'After load')
  await button(page, 'Debugger').click()
  await expect(event(page)).toHaveValue(fmt(end - 1))
  await expect(page.getByLabel('Branch', { exact: true })).toHaveValue('Experiment')
  await frameEquals(page, raw)
  await page.getByLabel('Program').selectOption('repeat')
  await expect(page.locator('.viewport > .coordinates')).toContainText('(42, 17)')
  await expect(button(page, 'Patch before vs after')).toHaveCount(0)
  await heat.click()
  await expect(counts).toHaveText(['None 12,287', 'Once 0', 'Multiple 1'])
  await page.getByTestId('write').last().click()
  await button(page, 'Back').click()
  await expect(counts).toHaveText(['None 12,287', 'Once 1', 'Multiple 0'])
})
test('register panel reports the actual transition in both directions', async ({ page }) => {
  await open(page)
  await button(page, 'Reset').click()
  await button(page, 'Registers').click()
  await expect(page.locator('.reg-change')).toHaveText('No register change')
  const ref = new Engine(read('programs/harbor.elf'), '')
  let found = false
  try {
    for (let i = 0; i < 16; i++) {
      const prev: View = JSON.parse(ref.view(0, 0))
      ref.step()
      const cur: View = JSON.parse(ref.view(0, 0))
      await button(page, 'Step').click()
      await expect(event(page)).toHaveValue(fmt(i + 1))
      const n = cur.regs.findIndex((r, k) => r !== prev.regs[k])
      if (n === -1) {
        await expect(page.locator('.reg-change')).toHaveText('No register change')
        continue
      }
      expect(n).toBeGreaterThan(0)
      const a = hex(prev.regs[n], 8),
        b = hex(cur.regs[n], 8)
      await expect(page.locator('.reg-change')).toContainText(a + ' → ' + b)
      await button(page, 'Back').click()
      await expect(page.locator('.reg-change')).toContainText('Undo #' + (i + 1))
      await expect(page.locator('.reg-change')).toContainText(b + ' → ' + a)
      found = true
      break
    }
    expect(found).toBe(true)
  } finally {
    ref.free()
  }
})
test('Arcade controls stay reachable on desktop and mobile', async ({ page }) => {
  await open(page)
  for (const width of [1440, 1120, 911, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 960 })
    await expect.poll(() => page.evaluate(() => document.body.scrollWidth)).toBe(width)
    for (const name of [
      'Guided demo',
      'Patch before vs after',
      'Write heatmap',
      'Run',
      'Back',
      'Reset',
      'Watchpoint',
    ]) {
      await button(page, name).click({ trial: true, timeout: 2200 })
    }
    await button(page, 'Patch before vs after').click()
    await expect(page.locator('.timing-diff')).toHaveCount(3)
    expect(await page.evaluate(() => document.body.scrollWidth)).toBe(width)
    await button(page, 'Debugger').click()
    await expect(page.locator('.status')).toHaveText('EBREAK')
  }
})

async function importElf(page: Page, name: string, map?: string) {
  await button(page, 'Open ELF or C').click()
  await page.getByLabel('ELF file').setInputFiles('programs/' + name + '.elf')
  if (map) await page.getByLabel('Source map (optional)').setInputFiles('programs/' + map + '.json')
  await button(page, 'Load ELF').click()
  await expect(page.locator('dialog.tools')).not.toBeAttached()
  await expect(page.getByLabel('Program')).toHaveValue('custom')
  await expect(page.locator('.status')).toHaveText('EBREAK')
}
test('invalid ELF and oversize input leave the running session intact', async ({ page }) => {
  await open(page)
  await seek(page, last.id)
  await button(page, 'Open ELF or C').click()
  const file = page.getByLabel('ELF file')
  await file.setInputFiles({
    name: 'bad.elf',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from([3, 2, 1]),
  })
  await button(page, 'Load ELF').click()
  await expect(page.getByRole('alert')).toContainText('Truncated ELF')
  await file.setInputFiles({
    name: 'huge.elf',
    mimeType: 'application/octet-stream',
    buffer: Buffer.alloc(2 * 1024 * 1024 + 1),
  })
  await button(page, 'Load ELF').click()
  await expect(page.getByRole('alert')).toContainText('2 MiB')
  await button(page, 'Close workspace').click()
  await expect(event(page)).toHaveValue(fmt(last.id))
  await expect(page.getByTestId('write')).toHaveCount(2)
  await button(page, 'Step').click()
  await expect(event(page)).toHaveValue(fmt(last.id + 1))
})
test('external ELF with and without a matching source map', async ({ page }) => {
  await open(page)
  await importElf(page, 'tiles')
  await expect(page.locator('.source-pane')).toHaveCount(0)
  await expect(button(page, 'Find stride read')).toHaveCount(0)
  await expect(button(page, 'Patch before vs after')).toHaveCount(0)
  const expected = Uint8Array.from({ length: 128 * 96 }, (_, p) =>
    (((p % 128) >> 3) ^ ((p >> 7) >> 3)) & 1 ? 243 : 44,
  )
  await frameEquals(page, expected)
  await importElf(page, 'tiles', 'tiles')
  await expect(page.locator('.source-pane')).toContainText('tiles.c')
  await frameEquals(page, expected)
  for (const map of [undefined, 'repeat']) {
    await importElf(page, 'harbor', map)
    await expect(page.locator('.source-pane')).toHaveCount(0)
    await expect(button(page, 'Patch before vs after')).toHaveCount(0)
    await button(page, 'Find stride read').click()
    await expect(event(page)).toHaveValue(String(full.read!.id))
    await button(page, 'Before load').click()
    await expect(page.getByLabel('RAM value')).toHaveValue('127')
  }
})
test('independent named branches, pair comparison, limits and deletion', async ({ page }) => {
  await open(page)
  async function forkAtRead() {
    await button(page, 'Find stride read').click()
    await button(page, 'Before load').click()
    await patch(page)
    await button(page, 'Debugger').click()
  }
  await forkAtRead()
  const branch = page.getByLabel('Branch', { exact: true })
  await button(page, 'Manage branches').click()
  const session = page.locator('.tools')
  await expect(session).toContainText('forked at #' + fmt(full.read!.id - 1))
  await expect(session).toContainText('127 → 128')
  await expect(session).toContainText('bytes')
  await page.getByLabel('Branch name').fill('Aligned')
  await button(page, 'Rename').click()
  await expect(session.locator('.branch-title b').last()).toHaveText('Aligned')
  await button(page, 'Close workspace').click()
  await seek(page, full.read!.id - 1)
  await button(page, 'RAM').click()
  await expect(page.getByLabel('RAM value')).toHaveValue('127')
  await button(page, 'RAM').click()
  await button(page, 'Last event').click()
  await branch.selectOption('Original')
  await button(page, 'Find stride read').click()
  await button(page, 'RAM').click()
  await patch(page)
  await button(page, 'Debugger').click()
  await expect(branch).toHaveValue('Experiment 2')
  await button(page, 'Manage branches').click()
  await page.getByLabel('Left branch').selectOption({ label: 'Aligned' })
  await page.getByLabel('Right branch').selectOption('Experiment 2')
  await button(page, 'Compare pair').click()
  await frameEquals(page, raw, 'Aligned')
  await frameEquals(page, baseline, 'Experiment 2')
  await expect(page.getByTestId('changed')).toHaveText('9,210 pixels changed')
  await button(page, 'Debugger').click()
  await forkAtRead()
  await expect(branch).toHaveValue('Experiment 3')
  await button(page, 'RAM').click()
  await page.getByLabel('RAM value').fill('119')
  await button(page, 'Fork & run').click()
  await expect(page.getByRole('alert')).toContainText('Branch limit reached')
  await button(page, 'Manage branches').click()
  await expect(session.locator('.branch-item')).toHaveCount(4)
  await expect(session.locator('.branch-item').first().getByText('Delete')).toHaveCount(0)
  const child = page.getByRole('region', { name: 'Experiment 3', exact: true })
  await expect(child).toContainText('Experiment 2 · forked at')
  await child.getByText('Delete', { exact: true }).click()
  await button(page, 'Confirm delete').click()
  await expect(session.locator('.branch-item')).toHaveCount(3)
  await button(page, 'Close workspace').click()
  await expect(branch).toHaveValue('Experiment 2')
  await branch.selectOption({ label: 'Aligned' })
  await expect(page.getByTestId('write')).toHaveCount(1)
  await frameEquals(page, raw)
  await branch.selectOption('Original')
  await expect(page.getByTestId('write')).toHaveCount(2)
  await frameEquals(page, baseline)
})

test('shared event budget bounds persistent traces and deletion makes space again', () => {
  const root = new Engine(read('programs/harbor.elf'), '')
  const entries = new Branches(root)
  try {
    const pc = (JSON.parse(root.view(0, 0)) as View).pc
    const limit = JSON.parse(root.info()).limit
    expect(entries.budget()).toBe(MAX_EVENTS)
    for (let i = 0; i < 2; i++) {
      entries.switch('Original')
      entries.fork(pc, 4, 0x6f) // jal x0, 0
      const e = entries.entry().engine
      expect(e.run(entries.budget(), 0xffffffff, 0xffffffff, false)).toBe('Trace limit reached')
      expect(e.end()).toBe(limit)
    }
    expect(entries.remaining()).toBe(0)
    const occupied = entries.list().reduce((a, b) => a + b.bytes, 0)
    expect(occupied).toBeLessThan(96 * 1024 * 1024)
    entries.switch('Original')
    expect(() => entries.fork(pc, 4, 0x13)).toThrow(/event limit/)
    expect(() => entries.remove('Original')).toThrow()
    expect(() => entries.rename('Original', 'New')).toThrow()
    entries.remove('Experiment')
    expect(entries.remaining()).toBe(limit)
    expect(entries.list().reduce((a, b) => a + b.bytes, 0)).toBeLessThan(occupied)
    entries.fork(pc, 4, 0x13)
    expect(entries.list()).toHaveLength(3)
  } finally {
    entries.free()
  }
})

test('the browser can replay two edits made after EBREAK one event at a time', async ({ page }) => {
  await open(page)
  await pixel(page, 127, 95)
  const start = baseline.at(-1)!
  for (const next of [start ^ 255, start ^ 31]) {
    await button(page, 'RAM').click()
    await button(page, 'Pixel').click()
    await page.getByLabel('RAM value').fill(String(next))
    await button(page, 'Fork & run').click()
    await button(page, 'Debugger').click()
  }
  await seek(page, full.end - 768)
  await button(page, 'Watchpoint').click()
  await button(page, 'Run').click()
  await expect(event(page)).toHaveValue(fmt(full.end + 2))
  await expect(page.locator('.viewport > .coordinates')).toContainText('Index ' + (start ^ 31))
  await button(page, 'Back').click()
  await expect(page.locator('.viewport > .coordinates')).toContainText('Index ' + (start ^ 255))
  await button(page, 'Back').click()
  await expect(page.locator('.viewport > .coordinates')).toContainText('Index ' + start)
  await button(page, 'Step').click()
  await button(page, 'Step').click()
  await expect(event(page)).toHaveValue(fmt(full.end + 2))
  await expect(page.getByTestId('write')).toHaveCount(0)
})
test('the guide can restart from repeat and program tools fit a phone', async ({ page }) => {
  await open(page)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByLabel('Program').selectOption('repeat')
  await expect(page.locator('.monitor-text')).toContainText('(42, 17)')
  await button(page, 'Guided demo').click()
  await expect(page.locator('.guide')).toContainText('Write history')
  await button(page, 'Open ELF or C').click()
  for (const label of ['Open ELF', 'C editor', 'Branches']) {
    await button(page, label).click()
    expect(await page.locator('dialog.tools').evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true)
  }
  await button(page, 'Close workspace').click()
  await expect(page.locator('.guide')).toContainText('Write history')
})

async function noRegisterChange(page: Page) {
  await expect(page.locator('.reg-change')).toHaveText('No register change')
  await expect(page.locator('.registers .modified')).toHaveCount(0)
}

test('Back, Step and Seek report the register transition in the direction travelled', async ({
  page,
}) => {
  await open(page)
  const ref = new Engine(read('programs/harbor.elf'), '')
  const readId = full.read!.id
  const abi: string[] = JSON.parse(ref.info()).abi
  const registers = button(page, 'Registers')
  function regsAt(time: number) {
    ref.seek(time)
    return (JSON.parse(ref.view(0, 0)) as View).regs
  }
  async function check(time: number, undo = false) {
    await expect(event(page)).toHaveValue(fmt(time))
    const from = regsAt(time + (undo ? 1 : -1))
    const to = regsAt(time)
    const i = to.findIndex((value, index) => value !== from[index])
    if (i === -1) return noRegisterChange(page)
    expect(i).toBeGreaterThan(0)
    const label = undo ? `Undo #${time + 1}` : `Event #${time}`
    await expect(page.locator('.reg-change')).toHaveText(
      `${label} · ${abi[i]} ${hex(from[i], 8)} → ${hex(to[i], 8)}`,
    )
    await expect(page.locator('.registers .modified strong')).toHaveText(hex(to[i], 8))
  }
  try {
    ref.run(full.end, 0xffffffff, 0xffffffff, false)
    await button(page, 'Find stride read').click()
    await registers.click()
    await check(readId)
    await button(page, 'Back').click()
    await check(readId - 1, true)
    await registers.click()
    const loaded = regsAt(readId)
    const dest = regsAt(readId - 1).findIndex((value, i) => value !== loaded[i])
    await expect(page.locator('.reg-brief .modified dt')).toHaveText(abi[dest])
    await registers.click()
    await button(page, 'Back').click()
    await check(readId - 2, true)
    for (const time of [readId - 1, readId]) {
      await button(page, 'Step').click()
      await check(time)
    }
    await button(page, 'Back').click()
    await check(readId - 1, true)
    await seek(page, readId)
    await check(readId)
    await button(page, 'Reset').click()
    await expect(event(page)).toHaveValue('0')
    await noRegisterChange(page)
    await button(page, 'Run').click()
    await expect(page.locator('.status')).toHaveText('EBREAK')
    await noRegisterChange(page)
  } finally {
    ref.free()
  }
})

test('undoing same-value and x0 writes does not highlight a preceding instruction', async ({ page }) => {
  await open(page)
  await button(page, 'Registers').click()
  const ref = new Engine(read('programs/harbor.elf'), '')
  try {
    // The startup code materializes the aligned stack pointer, then adds zero.
    let same = 0
    while (ref.time() < full.read!.id) {
      ref.step()
      const view: View = JSON.parse(ref.view(0, 0))
      if (view.code.find((i) => i.pc === view.lastPc)?.asm === 'addi sp, sp, 0') {
        same = view.time
        break
      }
    }
    expect(same).toBeGreaterThan(0)
    ref.run(full.end, 0xffffffff, 0xffffffff, false)
    ref.back()
    const ret: View = JSON.parse(ref.view(0, 0))
    expect(ret.code.find((i) => i.pc === ret.lastPc)?.asm).toMatch(/^jalr zero,/)
    for (const time of [same, ret.time]) {
      await seek(page, time)
      await noRegisterChange(page)
      await button(page, 'Back').click()
      await expect(event(page)).toHaveValue(fmt(time - 1))
      await noRegisterChange(page)
      await button(page, 'Step').click()
      await expect(event(page)).toHaveValue(fmt(time))
      await noRegisterChange(page)
    }
  } finally {
    ref.free()
  }
})

test('undoing a RAM patch restores memory without replaying the load into a register', async ({
  page,
}) => {
  await open(page)
  const readId = full.read!.id
  await button(page, 'Find stride read').click()
  await button(page, 'RAM').click()
  await patch(page)
  await button(page, 'Debugger').click()
  await seek(page, readId + 1)
  await button(page, 'Registers').click()
  await noRegisterChange(page)
  await button(page, 'Back').click()
  await expect(event(page)).toHaveValue(fmt(readId))
  await noRegisterChange(page)
  await button(page, 'RAM').click()
  await expect(page.getByLabel('RAM value')).toHaveValue(String(full.read!.value))
  await button(page, 'Registers').click()
  await noRegisterChange(page)
  const branch = page.getByLabel('Branch', { exact: true })
  await branch.selectOption('Original')
  await expect(event(page)).toHaveValue(fmt(full.end))
  await branch.selectOption('Experiment')
  await expect(event(page)).toHaveValue(fmt(readId))
  await button(page, 'Registers').click()
  await expect(page.locator('.reg-change')).toContainText('Event #' + readId)
  await button(page, 'Step').click()
  await expect(event(page)).toHaveValue(fmt(readId + 1))
  await noRegisterChange(page)
  await button(page, 'RAM').click()
  await expect(page.getByLabel('RAM value')).toHaveValue('128')
})

test('undoing a pixel store leaves all registers unchanged in both panels', async ({ page }) => {
  await open(page)
  await pixel(page, 63, 64)
  await page.getByTestId('write').last().click()
  await expect(event(page)).toHaveValue(fmt(last.id))
  await button(page, 'Registers').click()
  await noRegisterChange(page)
  const values = page.locator('.registers strong')
  const before = await values.allTextContents()
  expect(before).toHaveLength(32)
  await button(page, 'Back').click()
  await expect(event(page)).toHaveValue(fmt(last.id - 1))
  await expect(page.getByTestId('write')).toHaveCount(1)
  await expect(values).toHaveText(before)
  await noRegisterChange(page)
  await button(page, 'Registers').click()
  await expect(page.locator('.reg-brief .modified')).toHaveCount(0)
})

async function comparePair(page: Page, left: string, right: string) {
  await button(page, 'Manage branches').click()
  await page.getByLabel('Left branch').selectOption({ label: left })
  await page.getByLabel('Right branch').selectOption({ label: right })
  await button(page, 'Compare pair').click()
  await expect(page.locator('.pair .result h2')).toHaveText([left, right])
}

test('sibling branches show both stride patches in the selected order', async ({ page }) => {
  await open(page)
  const stride = hex(JSON.parse(engine.info()).stride)
  const old = full.read!.value
  const changes = [old + 1, old - 1]
  for (const value of changes) {
    await button(page, 'Find stride read').click()
    await button(page, 'Before load').click()
    await expect(page.getByLabel('RAM value')).toHaveValue(String(old))
    await page.getByLabel('RAM value').fill(String(value))
    await button(page, 'Fork & run').click()
    await page.locator('.result').first().getByRole('button', { name: 'Inspect' }).click()
    await expect(page.getByLabel('Branch', { exact: true })).toHaveValue('Original')
  }
  const names = ['Experiment', 'Experiment 2']
  for (const [left, right] of [
    [0, 1],
    [1, 0],
  ]) {
    await comparePair(page, names[left], names[right])
    await expect(page.locator('.pair .result')).toContainText(
      [left, right].map((i) => `RAM ${stride} · ${old} → ${changes[i]}`),
    )
    await button(page, 'Debugger').click()
  }
})

test('renamed branches retain inherited patches and widths on desktop and mobile', async ({ page }) => {
  await open(page)
  const { stride, screen } = JSON.parse(engine.info())
  const left = page.locator('.pair .result').first()
  const right = page.locator('.pair .result').last()
  const read = full.read!
  const parent = 'Aligned output'
  const child = 'Single pixel and stride edit'
  async function rename(name: string) {
    await button(page, 'Manage branches').click()
    const item = page.locator('.branch-item').last()
    await item.getByLabel('Branch name').fill(name)
    await item.getByRole('button', { name: 'Rename' }).click()
    await expect(item.locator('.branch-title b')).toHaveText(name)
    await button(page, 'Close workspace').click()
  }
  await button(page, 'Find stride read').click()
  await button(page, 'Before load').click()
  await patch(page)
  const inherited = [`RAM ${hex(stride)} · ${read.value} → 128`, `#${fmt(read.id)} · 4 B`]
  await expect(left.locator('.patch-info')).toHaveText('No RAM patches')
  await expect(right.locator('.patch-info li span')).toHaveText(inherited)
  await button(page, 'Debugger').click()
  await rename(parent)

  const end = Number(await page.getByLabel('Execution timeline').getAttribute('max'))
  const old = raw[full.pixel]
  const next = old ^ 255
  await button(page, 'RAM').click()
  await button(page, 'Pixel').click()
  await expect(page.getByLabel('RAM value')).toHaveValue(String(old))
  await page.getByLabel('RAM value').fill(String(next))
  await button(page, 'Fork & run').click()
  await expect(left.locator('h2')).toHaveText(parent)
  await expect(right.locator('summary')).toHaveText('2 RAM patches')
  await button(page, 'Debugger').click()
  await button(page, 'RAM').click()
  await button(page, 'stride').click()
  await page.getByLabel('Width').selectOption('2')
  await expect(page.getByLabel('RAM value')).toHaveValue('128')
  await page.getByLabel('RAM value').fill('512')
  await button(page, 'Fork & run').click()
  await expect(right.locator('summary')).toHaveText('3 RAM patches')
  await button(page, 'Debugger').click()
  await rename(child)
  const history = [
    ...inherited,
    `RAM ${hex(screen + full.pixel)} · ${old} → ${next}`,
    `#${fmt(end + 1)} · 1 B`,
    `RAM ${hex(stride)} · 128 → 512`,
    `#${fmt(end + 2)} · 2 B`,
  ]
  for (const mobile of [false, true]) {
    const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 960 }
    await page.setViewportSize(viewport)
    await comparePair(page, mobile ? child : parent, mobile ? parent : child)
    const [one, many] = mobile ? [right, left] : [left, right]
    await expect(one.locator('.patch-info li span')).toHaveText(inherited)
    await expect(many.locator('.patch-info ol')).toBeHidden()
    await many.locator('summary').click()
    await expect(many.locator('ol')).toBeVisible()
    await expect(many.locator('li span')).toHaveText(history)
    await expect(page.getByTestId('changed')).toHaveText('1 pixel changed')
    await button(page, 'Pixel diff').click()
    await expect(page.getByText('Changed pixels in pink')).toBeVisible()
    await expect(many.locator('li span')).toHaveText(history)
    const widths = await page
      .locator('body, .comparison, .result, .patch-info, .patch-info ol')
      .evaluateAll((els) => els.map((el) => el.scrollWidth - el.clientWidth))
    expect(Math.max(...widths)).toBe(0)
    const frames = await page
      .locator('.pair canvas')
      .evaluateAll((els) => els.map((el) => el.getBoundingClientRect().width))
    expect(frames[0]).toBeGreaterThan(0)
    expect(frames[0]).toBe(frames[1])
    await many.locator('summary').click()
    await expect(many.locator('ol')).toBeHidden()
    await button(page, 'Debugger').click()
  }
})
