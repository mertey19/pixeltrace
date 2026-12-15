import { useState } from 'react'
import { ArrowLeft, GitBranch, GitCompare, Layers, ArrowRight } from 'lucide-react'
import { PixelCanvas, Swatch } from './Screen'
import { coords, fmt, hex, type Branch, type Compare } from './protocol'

export function Comparison({
  data,
  initial,
  close,
}: {
  data: Compare
  initial: number
  close: (branch: Branch) => void
}) {
  const [pixel, setPixel] = useState(initial)
  const [diff, setDiff] = useState(false)
  const { original, experiment } = data
  const patch = experiment.patches.at(-1) ?? original.patches.at(-1)
  const changed = original.frame.reduce((n, c, i) => n + Number(c !== experiment.frame[i]), 0)
  return (
    <main className="comparison">
      <div className="compare-bar">
        <button className="subtle" onClick={() => close(data.right.id)}>
          <ArrowLeft />
          Debugger
        </button>
        <h1>
          <GitCompare />
          Compare branches
        </h1>
        <div className="grow" />
        <span className="patch-info">
          {patch && (
            <>
              RAM {hex(patch.addr)} · {patch.old} → {patch.value}
            </>
          )}
        </span>
        <button className="subtle" aria-pressed={diff} onClick={() => setDiff(!diff)}>
          <Layers />
          Pixel diff
        </button>
      </div>
      <div className="pair">
        {(['Original', 'Experiment'] as const).map((branch) => {
          const base = branch === 'Original'
          const side = base ? data.left : data.right
          const r = base ? original : experiment
          return (
            <section className="panel result" key={branch}>
              <div className="bar">
                <h2>
                  <GitBranch />
                  {side.name}
                </h2>
                {r.strideValue !== null && <span className="mono">stride = {r.strideValue}</span>}
                <span className="grow" />
                <button className="quiet" onClick={() => close(side.id)}>
                  Inspect <ArrowRight />
                </button>
              </div>
              <div className="stage">
                <PixelCanvas
                  frame={r.frame}
                  pixel={pixel}
                  select={setPixel}
                  label={side.name}
                  diff={!base && diff ? original.frame : undefined}
                />
              </div>
              <div className="coordinates">
                <span>{coords(pixel)}</span>
                <span>Index {r.frame[pixel]}</span>
                <Swatch index={r.frame[pixel]} rgb />
                <span className="grow" />
                <span>{r.stop ?? 'Paused'}</span>
              </div>
              <dl className="metrics">
                {Object.entries({
                  Writes: r.stats.writes,
                  'Pixels written': r.stats.unique,
                  'Multiple writes': r.stats.overlaps,
                  Untouched: r.stats.untouched,
                }).map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{fmt(value)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          )
        })}
      </div>
      <div className="compare-summary">
        <strong data-testid="changed">
          {fmt(changed)} {changed === 1 ? 'pixel' : 'pixels'} changed
        </strong>
        {diff && (
          <span>
            <i />
            Changed pixels in pink
          </span>
        )}
        {patch && (
          <span>
            Patch #{fmt(patch.id)} · {patch.width} byte{patch.width === 1 ? '' : 's'}
          </span>
        )}
      </div>
    </main>
  )
}
