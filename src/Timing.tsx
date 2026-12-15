import { useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { PixelCanvas } from './Screen'
import { fmt, guidePixel, type Snapshot } from './protocol'

export function Timing({ data, close }: { data: NonNullable<Snapshot['timing']>; close: () => void }) {
  const [pixel, setPixel] = useState(guidePixel)
  const { original, before, after } = data
  return (
    <main className="comparison timing">
      <div className="compare-bar">
        <button className="subtle" onClick={close}>
          <ArrowLeft />
          Debugger
        </button>
        <h1>Patch before vs after</h1>
      </div>
      <div className="timing-cards">
        {(
          [
            ['Original', original],
            ['Before load', before],
            ['After load', after],
          ] as const
        ).map(([label, trial]) => {
          const changes = original.frame.reduce((n, v, i) => n + Number(v !== trial.frame[i]), 0)
          return (
            <section className="result panel" key={label}>
              <div className="bar">
                <h2>{label}</h2>
                <div className="grow" />
                <span className="mono">{trial.stop}</span>
              </div>
              <div className="stage">
                <PixelCanvas frame={trial.frame} pixel={pixel} select={setPixel} label={label} />
              </div>
              <dl className="metrics">
                {Object.entries({
                  'RAM stride': trial.strideValue,
                  'CPU read': trial.loaded,
                  Overlaps: trial.stats.overlaps,
                }).map(([title, num]) => (
                  <div key={title}>
                    <dt>{title}</dt>
                    <dd>{num === null ? '—' : fmt(num)}</dd>
                  </div>
                ))}
              </dl>
              <strong className="timing-diff">
                {trial === original ? 'Reference frame' : fmt(changes) + ' pixels changed'}
              </strong>
            </section>
          )
        })}
      </div>
      <p>
        The late patch sets RAM to {after.strideValue}, but the loop keeps using {after.loaded} because
        the CPU already loaded it into a register.
      </p>
    </main>
  )
}
