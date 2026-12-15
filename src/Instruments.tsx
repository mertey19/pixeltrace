import { Crosshair } from 'lucide-react'
import { coords, hex, width, height, type Snapshot } from './protocol'
type Sampling = { s: Snapshot; colors: string[]; pick: (offset: number) => void }
function SampleGrid({ s, colors, pick, columns, rows }: { columns: number; rows: number } & Sampling) {
  const x = s.pixel % width,
    y = Math.floor(s.pixel / width)
  return (
    <div className="sample-grid" style={{ gridTemplateColumns: `repeat(${columns},1fr)` }}>
      {Array.from({ length: rows * columns }, (_, k) => {
        const a = x + (k % columns) - (columns >> 1),
          b = y + Math.floor(k / columns) - (rows >> 1)
        if (a < 0 || a >= width || b < 0 || b >= height) return <i key={k} />
        const p = b * width + a
        return (
          <button
            aria-label={'Select pixel ' + coords(p)}
            key={k}
            title={coords(p) + '  ' + colors[s.frame[p]]}
            tabIndex={-1}
            className={p === s.pixel ? 'center' : ''}
            onClick={() => pick(p)}
            style={{ backgroundColor: colors[s.frame[p]] }}
          />
        )
      })}
    </div>
  )
}
export function FrameSummary(props: Sampling & { show: number }) {
  const { s, colors, show } = props
  const index = s.frame[show]
  return (
    <div className="frame-summary">
      <SampleGrid {...props} columns={9} rows={5} />
      <div className="monitor-text">
        <div>
          <Crosshair />
          {show === s.pixel ? 'Pixel' : 'Cursor'} <b>{coords(show)}</b>
        </div>
        <div>
          Address <b>{hex(s.info.screen + show)}</b>
        </div>
        <div>
          Index {index}
          <b>
            <i style={{ background: colors[index] }} />
            {colors[index]}
          </b>
        </div>
      </div>
    </div>
  )
}
