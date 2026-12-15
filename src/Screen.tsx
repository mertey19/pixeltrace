import { useLayoutEffect, useRef, useState } from 'react'
import {
  ArrowRight,
  CornerDownRight,
  Crosshair,
  Eye,
  Grid2x2,
  History,
  Maximize2,
  Monitor,
  X,
} from 'lucide-react'
import type { ReactNode } from 'react'
import { FrameSummary } from './Instruments'
import palette from '../programs/palette.bin?bytes'
import { coords, fmt, height, hex, width, type Command, type Snapshot, type Write } from './protocol'

const colors = Array.from(
  { length: 256 },
  (_, i) =>
    '#' +
    Array.from(palette.slice(i * 3, i * 3 + 3), (v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase(),
)
export function Swatch({ index, rgb = false }: { index: number; rgb?: boolean }) {
  return (
    <span className="swatch" title={`Palette ${index} · ${colors[index]}`}>
      <i style={{ background: colors[index] }} />
      {rgb ? colors[index] : index}
    </span>
  )
}

type ImageProps = {
  frame: Uint8Array
  pixel: number
  select: (p: number) => void
  label?: string
  grid?: boolean
  diff?: Uint8Array
  heat?: Uint8Array
  hover?: (p: number | null) => void
}
const buckets = [
  [45, 32, 68],
  [85, 191, 180],
  [255, 137, 80],
]
export function PixelCanvas({
  frame,
  pixel,
  select,
  grid,
  diff,
  heat,
  hover,
  label = 'Framebuffer',
}: ImageProps) {
  const ref = useRef<HTMLCanvasElement>(null)
  useLayoutEffect(() => {
    const ctx = ref.current!.getContext('2d')!
    const image = ctx.createImageData(width, height)
    for (let p = 0; p < frame.length; p++) {
      const index = frame[p] * 3
      const changed = diff && diff[p] !== frame[p]
      for (let i = 0; i < 3; i++) {
        const c = palette[index + i]
        image.data[p * 4 + i] = heat
          ? buckets[heat[p]][i]
          : changed
            ? [255, 93, 128][i]
            : diff
              ? c * 0.4
              : c
      }
      image.data[p * 4 + 3] = 255
    }
    ctx.putImageData(image, 0, 0)
  }, [frame, diff, heat])

  function offset(e: React.MouseEvent<HTMLCanvasElement>) {
    // DOMRect and client coordinates are both in CSS pixels, even on HiDPI.
    const r = e.currentTarget.getBoundingClientRect()
    const x = Math.min(width - 1, Math.max(0, Math.floor(((e.clientX - r.left) * width) / r.width)))
    const y = Math.min(height - 1, Math.max(0, Math.floor(((e.clientY - r.top) * height) / r.height)))
    return y * width + x
  }
  return (
    <div className={'bitmap' + (grid ? ' grid-on' : '')}>
      <canvas
        ref={ref}
        width={width}
        height={height}
        aria-label={label}
        tabIndex={0}
        onMouseMove={(e) => hover?.(offset(e))}
        onMouseLeave={() => hover?.(null)}
        onClick={(e) => select(offset(e))}
        onKeyDown={(e) => {
          const d: Record<string, number> = {
            ArrowUp: -width,
            ArrowDown: width,
            ArrowLeft: -1,
            ArrowRight: 1,
          }
          if (d[e.key]) {
            e.preventDefault()
            e.stopPropagation()
            hover?.(null)
            select(Math.max(0, Math.min(width * height - 1, pixel + d[e.key])))
          }
        }}
      />
      <div
        className="reticle"
        style={{
          left: (((pixel % width) + 0.5) / width) * 100 + '%',
          top: ((Math.floor(pixel / width) + 0.5) / height) * 100 + '%',
        }}
      />
    </div>
  )
}
type Props = {
  controls: ReactNode
  state: Snapshot
  send: (cmd: Command) => void
  focus: number | null
  pick: (pixel: number) => void
  jump: (write: Write) => void
}

export function Screen({ controls, state: s, send, focus, pick, jump }: Props) {
  const [heat, setHeat] = useState(false)
  const [grid, setGrid] = useState(false)
  const [over, setOver] = useState<number | null>(null)
  const zoom = useRef<HTMLDialogElement>(null)
  const addr = s.info.screen + s.pixel
  const watched = addr === s.watch
  const show = over ?? s.pixel
  const props = {
    heat: heat ? s.heat : undefined,
    frame: s.frame,
    pixel: s.pixel,
    select: pick,
    grid,
    hover: setOver,
  }
  const meta = (
    <div className="coordinates">
      <span>
        <Crosshair size={14} />
        {coords(show)}
      </span>
      <b>{hex(s.info.screen + show)}</b>
      <span>Index {s.frame[show]}</span>
      <Swatch index={s.frame[show]} rgb />
    </div>
  )
  return (
    <section className="panel screen-panel">
      <section className="viewport panel">
        <div className="bar frame-bar">
          <h2>
            <Monitor />
            Framebuffer
          </h2>
          <span className="dim mono">128 × 96</span>
          <button className="heat-toggle" aria-pressed={heat} onClick={() => setHeat(!heat)}>
            Write heatmap
          </button>
          <div className="grow" />
          <button
            className="icon"
            aria-label="Pixel grid"
            title="Pixel grid"
            aria-pressed={grid}
            onClick={() => setGrid(!grid)}
          >
            <Grid2x2 />
          </button>
          <button
            className="icon"
            title="Enlarge framebuffer"
            aria-label="Enlarge framebuffer"
            onClick={() => zoom.current?.showModal()}
          >
            <Maximize2 />
          </button>
        </div>
        <div className="glass">
          <div className="stage">
            <PixelCanvas {...props} />
          </div>
        </div>
        {heat && (
          <div className="heat-key">
            <span>None {fmt(s.stats.untouched)}</span>
            <span>Once {fmt(s.stats.unique - s.stats.overlaps)}</span>
            <span>Multiple {fmt(s.stats.overlaps)}</span>
          </div>
        )}
        {meta}

        <FrameSummary show={show} s={s} colors={colors} pick={pick} />
        {controls}
      </section>
      <section className="writing panel">
        <div className="bar history-bar">
          <h2>
            <History />
            Write history
          </h2>
          <span className="count">{fmt(s.writeCount)}</span>
          <div className="grow" />
          <button
            className="quiet"
            aria-pressed={watched}
            title="Break after a CPU write to this pixel"
            onClick={() => send({ type: 'points', brk: s.brk, watch: watched ? null : addr })}
          >
            <Eye />
            {watched ? 'Watching' : 'Watchpoint'}
          </button>
        </div>
        {s.writeCount > s.writes.length && (
          <div className="history-pages">
            <button
              disabled={s.writeStart === 0}
              onClick={() => send({ type: 'history', skip: s.writeCount - s.writeStart })}
            >
              Older
            </button>
            {fmt(s.writeStart + 1)}–{fmt(s.writeStart + s.writes.length)}
            <button
              disabled={s.writeStart + s.writes.length === s.writeCount}
              onClick={() =>
                send({
                  type: 'history',
                  skip: Math.max(0, s.writeCount - s.writeStart - s.writes.length - 128),
                })
              }
            >
              Newer
            </button>
          </div>
        )}
        <div className="history" key={s.writeCount - s.writeStart - s.writes.length}>
          <div className="history-grid columns">
            <span>Event</span>
            <span>PC / instruction</span>
            <span>Old → New</span>
            <span>Source</span>
            <span />
          </div>
          <div className="write-list">
            {!s.writes.length && (
              <p className="empty">
                No CPU writes to {hex(addr)}
                {s.time === s.end ? ' in this run' : ` through event #${fmt(s.time)}`}.
              </p>
            )}
            {s.writes.map((w) => (
              <button
                key={w.id}
                data-testid="write"
                className={'history-grid write' + (focus === w.id ? ' chosen' : '')}
                onClick={() => jump(w)}
                title={`Jump to write #${fmt(w.id)} · ${w.asm} · ${hex(w.addr)} · ${w.width} byte(s)`}
                aria-label={`Jump to write #${fmt(w.id)}`}
              >
                <span className="event-id">#{fmt(w.id)}</span>
                <span className="store">
                  <span>{hex(w.pc)}</span>
                  <span>{w.asm}</span>
                </span>
                <span className="change">
                  <Swatch index={w.old} />
                  <ArrowRight size={12} />
                  <Swatch index={w.value} />
                </span>
                <span className="source-read" title="Previous source read and C location">
                  {w.src !== null && coords(w.src)}
                  {w.modified && <small className="modified-store">Modified instruction</small>}
                  {w.line && (
                    <small>
                      {s.info.map?.file}:{w.line}
                    </small>
                  )}
                </span>
                <span className="jump">
                  <CornerDownRight />
                  <span>Jump to write</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      </section>
      <dialog className="zoom" ref={zoom}>
        <div className="bar">
          <h2>
            <Monitor />
            Framebuffer
          </h2>
          <div className="grow" />
          <button
            className="icon"
            aria-label="Close enlarged view"
            onClick={() => zoom.current?.close()}
          >
            <X />
          </button>
        </div>
        <div className="stage">
          <PixelCanvas {...props} label="Enlarged framebuffer" />
        </div>
        {meta}
      </dialog>
    </section>
  )
}
