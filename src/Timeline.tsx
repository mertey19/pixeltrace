import { useState } from 'react'
import {
  Activity,
  ChevronFirst,
  ChevronLast,
  Eye,
  GitBranch,
  GitCompare,
  StopCircle,
} from 'lucide-react'
import { fmt, hex, type Command, type Snapshot } from './protocol'
type Props = { manage: () => void; state: Snapshot; send: (cmd: Command) => void }
export function Timeline({ state: s, send, manage }: Props) {
  const [value, setValue] = useState<string | null>(null)
  const position = (n: number) => (n / Math.max(1, s.end)) * 100 + '%'
  const seek = (time: number) => send({ type: 'seek', time })
  return (
    <div className="timeline panel">
      <div className="time-header">
        <h2>
          <Activity />
          Timeline
        </h2>
        <span className="branch">
          <GitBranch />
          {s.hasFork ? (
            <select
              aria-label="Branch"
              value={s.branch}
              onChange={(e) => send({ type: 'switch', branch: e.target.value as Snapshot['branch'] })}
            >
              {s.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ) : (
            s.branch
          )}
        </span>
        <button
          className="quiet branch-manager"
          onClick={manage}
          title="Manage branches"
          aria-label="Manage branches"
        >
          <GitBranch />
          <span>Branches</span>
        </button>
        {s.hasFork && (
          <button className="quiet compare-btn" onClick={() => send({ type: 'compare' })}>
            <GitCompare />
            Compare
          </button>
        )}
        {s.brk !== null && (
          <button
            className="marker-label"
            title="Remove breakpoint"
            onClick={() => send({ type: 'points', brk: null, watch: s.watch })}
          >
            <StopCircle />
            {hex(s.brk)} ×
          </button>
        )}
        {s.watch !== null && (
          <button
            className="marker-label"
            title="Remove watchpoint"
            onClick={() => send({ type: 'points', brk: s.brk, watch: null })}
          >
            <Eye />
            {hex(s.watch)} ×
          </button>
        )}
        <div className="grow" />
        <div className="legend">
          {s.read && (
            <span>
              <i className="read-mark" />
              Stride read
            </span>
          )}
          <span>
            <i className="write-mark" />
            Pixel writes
          </span>
          {s.patches.length > 0 && (
            <span>
              <i className="patch-mark" />
              RAM patch
            </span>
          )}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (value && /^\d+$/.test(value)) seek(Math.min(s.end, Number(value)))
            setValue(null)
          }}
        >
          <input
            aria-label="Event number"
            title="Go to event"
            value={value ?? fmt(s.time)}
            onChange={(e) => setValue(e.target.value)}
            onBlur={() => setValue(null)}
            onFocus={(e) => e.target.select()}
          />
          <span>/ {fmt(s.end)}</span>
        </form>
      </div>
      <div className="scrub">
        <button className="icon" aria-label="First event" title="Go to start" onClick={() => seek(0)}>
          <ChevronFirst />
        </button>
        <div className="ruler">
          <div className="track">
            <div className="played" style={{ width: position(s.time) }} />
          </div>
          {s.read && <i className="read-mark" style={{ left: position(s.read.id) }} />}
          {s.writes.map((w) => (
            <i key={w.id} className="write-mark" style={{ left: position(w.id) }} />
          ))}
          {s.patches.map((p) => (
            <i key={p.id} className="patch-mark" style={{ left: position(p.id) }} />
          ))}
          <input
            type="range"
            aria-label="Execution timeline"
            min={0}
            max={s.end}
            value={s.time}
            onChange={(e) => seek(Number(e.target.value))}
          />
        </div>
        <button className="icon" aria-label="Last event" title="Go to end" onClick={() => seek(s.end)}>
          <ChevronLast />
        </button>
      </div>
    </div>
  )
}
export function Status({ state: s }: { state: Snapshot }) {
  const status = s.running
    ? 'Running'
    : (s.reason ?? s.stop ?? (s.cpuStop ? s.cpuStop + ' · patch pending' : 'Paused'))
  return (
    <footer>
      <span className={'status' + (s.running ? ' active' : '')}>
        <i />
        {status}
      </span>
      <span>PC {hex(s.pc, 8)}</span>
      <span>RV32I</span>
      <span>WASM</span>
      <div className="grow" />
      <div className="shortcuts">
        <span>
          <kbd>Space</kbd> Run / Pause
        </span>
        <span>
          <kbd>→</kbd> Step
        </span>
        <span>
          <kbd>←</kbd> Back
        </span>
        <span>
          <kbd>R</kbd> Reset
        </span>
      </div>
    </footer>
  )
}
