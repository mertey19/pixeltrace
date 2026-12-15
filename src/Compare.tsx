import { useState } from 'react'
import { ArrowLeft, GitBranch, GitCompare, Layers, ArrowRight } from 'lucide-react'
import { PixelCanvas, Swatch } from './Screen'
import { coords, fmt, hex, type Branch, type Compare, type Patch } from './protocol'

function PatchHistory({ patches }: { patches: Patch[] }) {
  if (!patches.length) return <span>No RAM patches</span>
  const rows = (
    <ol>
      {patches.map((p) => (
        <li key={p.id}>
          <span>
            RAM {hex(p.addr)} · {p.old} → {p.value}
          </span>
          <span>
            #{fmt(p.id)} · {p.width} B
          </span>
        </li>
      ))}
    </ol>
  )
  if (patches.length === 1) return rows
  return (
    <details>
      <summary>{fmt(patches.length)} RAM patches</summary>
      {rows}
    </details>
  )
}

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
  const sides = [
    { branch: data.left, result: original },
    { branch: data.right, result: experiment },
  ]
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
        <button className="subtle" aria-pressed={diff} onClick={() => setDiff(!diff)}>
          <Layers />
          Pixel diff
        </button>
      </div>
      <div className="pair">
        {sides.map(({ branch: side, result: r }, index) => (
          <section className="panel result" key={side.id} aria-label={side.name}>
            <div className="bar">
              <h2 title={side.name}>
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
                diff={index === 1 && diff ? original.frame : undefined}
              />
            </div>
            <div className="coordinates">
              <span>{coords(pixel)}</span>
              <span>Index {r.frame[pixel]}</span>
              <Swatch index={r.frame[pixel]} rgb />
              <span className="grow" />
              <span>{r.stop ?? 'Paused'}</span>
            </div>
            <div className="patch-info">
              <PatchHistory patches={r.patches} />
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
        ))}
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
      </div>
    </main>
  )
}
