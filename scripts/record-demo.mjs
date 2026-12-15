import { chromium, expect } from '@playwright/test'
import { existsSync, mkdirSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { spawnSync } from 'node:child_process'

const size = { width: 1440, height: 960 }
const out = 'docs/media'
mkdirSync(out, { recursive: true })
const browser = await chromium.launch({
  channel: existsSync('C:/Program Files/Google/Chrome/Application/chrome.exe') ? 'chrome' : undefined,
})
const context = await browser.newContext({
  viewport: size,
  offline: true,
  recordVideo: { dir: 'node_modules/.cache/record', size },
})
const page = await context.newPage()
const recording = page.video()
const button = (name) => page.getByRole('button', { name, exact: true })
const started = performance.now()
async function until(second) {
  const remaining = started + second * 1000 - performance.now()
  if (remaining > 0) await page.waitForTimeout(remaining)
}
async function click(target, second) {
  await until(second - 0.35)
  await target.hover()
  await until(second)
  await target.click()
}
try {
  await page.goto(pathToFileURL(resolve('dist/PixelTrace.html')).href)
  await expect(page.locator('.status')).toHaveText('EBREAK')
  // Playwright omits the system cursor. Mark real pointer events only in the recording.
  await page.evaluate(() => {
    const dot = document.createElement('span')
    dot.style.cssText =
      'position:fixed;pointer-events:none;z-index:9999;width:13px;height:13px;border-radius:50%;border:2px solid #171322;background:#fff;box-shadow:0 0 0 1px #fff;transform:translate(-50%,-50%);display:none'
    document.body.append(dot)
    document.addEventListener('pointermove', (e) =>
      Object.assign(dot.style, { display: 'block', left: e.clientX + 'px', top: e.clientY + 'px' }),
    )
    document.addEventListener('pointerdown', (e) => {
      const mark = dot.cloneNode()
      Object.assign(mark.style, {
        left: e.clientX + 'px',
        top: e.clientY + 'px',
        width: '38px',
        height: '38px',
        background: '#ffd36a30',
        border: '3px solid #ffce54',
        boxShadow: '0 0 2px 1px black',
      })
      document.body.append(mark)
      setTimeout(() => mark.remove(), 650)
    })
  })
  await click(button('Guided demo'), 2)
  const canvas = page.locator('canvas[aria-label=Framebuffer]')
  const bounds = await canvas.boundingBox()
  await until(3.6)
  await page.mouse.move(bounds.x + (63.5 * bounds.width) / 128, bounds.y + (64.5 * bounds.height) / 96)
  await until(4)
  await page.mouse.down()
  await page.mouse.up()
  await expect(page.getByTestId('write')).toHaveCount(2)
  await click(button('Write heatmap'), 6.5)
  await click(button('Write heatmap'), 9)
  await click(page.getByTestId('write').last(), 10.5)
  await expect(page.locator('.asm-row.current')).toContainText('sb')
  await expect(page.locator('.source-row.current')).toContainText('framebuffer')
  await click(button('Back'), 14)
  await expect(page.getByTestId('write')).toHaveCount(1)
  await click(button('Step'), 16)
  await click(button('Find stride read'), 18)
  await click(button('Before load'), 21)
  const input = page.getByLabel('RAM value')
  await expect(input).toHaveValue('127')
  await click(input, 23.5)
  await input.selectText()
  await input.pressSequentially('128', { delay: 210 })
  await click(button('Fork & run'), 26.5)
  await expect(page.getByRole('heading', { name: 'Compare branches' })).toBeVisible()
  await click(button('Pixel diff'), 31.5)
  await click(button('Debugger'), 34)
  await click(button('Patch before vs after'), 35.5)
  await expect(page.locator('.timing-diff')).toHaveCount(3)
  await page.mouse.move(10, 14)
  await until(41)
} finally {
  await context.close()
  await browser.close()
}
const webm = await recording.path()
const encoder = process.env.FFMPEG ?? 'ffmpeg'
const result = spawnSync(
  encoder,
  [
    '-loglevel',
    'error',
    '-y',
    '-i',
    webm,
    '-an',
    '-c:v',
    'libx264',
    '-crf',
    '17',
    '-preset',
    'fast',
    '-pix_fmt',
    'yuv420p',
    '-movflags',
    '+faststart',
    out + '/PixelTrace.mp4',
  ],
  { stdio: 'inherit' },
)
if (result.error?.code === 'ENOENT') {
  await recording.saveAs(out + '/PixelTrace.webm')
  console.log('Saved WebM in ' + out)
} else if (result.status !== 0) throw result.error ?? Error('Video encoding failed')
else console.log('Saved H.264 MP4 in ' + out)
