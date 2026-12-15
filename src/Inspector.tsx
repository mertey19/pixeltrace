import { useState } from 'react'
import { ChevronDown, ChevronUp, CircuitBoard, GitFork, MemoryStick } from 'lucide-react'
import { hex, type Snapshot } from './protocol'
export type Drawer = 'registers' | 'memory' | null
type Props = {
  state: Snapshot
  drawer: Drawer
  setDrawer: (v: Drawer) => void
  address: number
  setAddress: (addr: number) => void
  width: number
  setWidth: (width: number) => void
  fork: (value: number) => void
}
export function Inspector(props: Props) {
  const { state: s, drawer, setDrawer } = props
  const delta = s.undone ?? s.register
  const toggle = (d: Drawer) => setDrawer(drawer === d ? null : d)
  return (
    <div className="inspector">
      <div className="bar">
        <button onClick={() => toggle('registers')} aria-expanded={drawer === 'registers'}>
          <CircuitBoard />
          Registers
          {drawer === 'registers' ? <ChevronDown /> : <ChevronUp />}
        </button>
        <button onClick={() => toggle('memory')} aria-expanded={drawer === 'memory'}>
          <MemoryStick />
          RAM
          {drawer === 'memory' ? <ChevronDown /> : <ChevronUp />}
        </button>
        <div className="grow" />
        {s.strideValue !== null && (
          <button
            className="stride"
            title="Inspect stride in RAM"
            onClick={() => {
              props.setWidth(4)
              props.setAddress(s.info.stride!)
              setDrawer('memory')
            }}
          >
            stride <b>{s.strideValue}</b>
          </button>
        )}
      </div>
      {!drawer && (
        <dl className="reg-brief">
          {[2, 10, 11, 12, 13, 14, 15, 16].map((i) => (
            <div key={i} className={i === s.lastReg ? 'modified' : ''}>
              <dt>{s.info.abi[i]}</dt>
              <dd>{hex(s.regs[i], 8)}</dd>
            </div>
          ))}
        </dl>
      )}
      {drawer === 'registers' && (
        <>
          <div className="reg-change">
            {delta ? (
              <>
                {s.undone ? 'Undo' : 'Event'} #{delta.id} · {s.info.abi[delta.index]}{' '}
                <b>
                  {hex(s.undone ? delta.value : delta.old, 8)} →{' '}
                  {hex(s.undone ? delta.old : delta.value, 8)}
                </b>
              </>
            ) : (
              'No register change'
            )}
          </div>
          <div className="registers">
            {s.regs.map((value, n) => (
              <div
                key={n}
                title={`x${n} / ${s.info.abi[n]} · ${value} unsigned · ${value | 0} signed`}
                className={delta?.index === n ? 'modified' : ''}
              >
                <span>x{n}</span> {s.info.abi[n]} <strong>{hex(value, 8)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {drawer === 'memory' && <Memory {...props} />}
    </div>
  )
}

function Memory({ state: s, address, setAddress, width, setWidth, fork }: Props) {
  const pos = address - s.memStart
  const loaded = pos >= 0 && pos + width <= s.bytes.length
  const current = loaded
    ? s.bytes.slice(pos, pos + width).reduceRight((acc, b) => acc * 256 + b, 0)
    : null
  const [location, setLocation] = useState<string | null>(null)
  const [edit, setEdit] = useState<{ key: string; value: string } | null>(null)
  const key = [s.program, s.branch, address, width, current, s.time].join('/')
  const input = edit?.key === key ? edit.value : String(current ?? '')
  const valid = /^(0x[\da-f]+|\d+)$/i.test(input) && Number(input) < 2 ** (width * 8)
  const validLocation =
    location === null || (/^(0x[\da-f]+|\d+)$/i.test(location) && Number(location) < s.info.ramSize)
  const aligned = address % width === 0
  function go(a: number) {
    setLocation(null)
    setAddress(a)
  }
  return (
    <div className="memory">
      <div className="mem-nav">
        <form
          onSubmit={(e) => {
            e.preventDefault()
            if (location !== null && validLocation) go(Number(location))
          }}
        >
          <input
            aria-label="RAM address"
            value={location ?? hex(address)}
            aria-invalid={!validLocation}
            onChange={(e) => setLocation(e.target.value)}
          />
          <button disabled={!validLocation}>Go</button>
        </form>
        {s.info.stride !== null && (
          <button
            aria-pressed={address === s.info.stride}
            onClick={() => {
              go(s.info.stride!)
              setWidth(4)
            }}
          >
            stride
          </button>
        )}
        <button
          aria-pressed={address === s.info.screen + s.pixel}
          onClick={() => {
            go(s.info.screen + s.pixel)
            setWidth(1)
          }}
        >
          Pixel
        </button>
        <span className="grow" />
        {s.access ? (
          <button
            className="last-access"
            title="Inspect the memory access of the last event"
            onClick={() => {
              go(s.access!.addr)
              setWidth(s.access!.width)
            }}
          >
            {s.access.write ? 'Write' : 'Read'} {hex(s.access.addr)} · {s.access.width} B
          </button>
        ) : (
          <span className="dim">Little-endian</span>
        )}
      </div>
      <div className="mem-scroll">
        <div className="mem-grid">
          {Array.from({ length: 4 }, (_, row) => (
            <div key={row}>
              <span>{hex(s.memStart + row * 16, 5)}</span>
              {s.bytes.slice(row * 16, row * 16 + 16).map((b, i) => {
                const addr = s.memStart + row * 16 + i
                return (
                  <button
                    key={addr}
                    title={`${hex(addr)} · ${b}`}
                    className={addr >= address && addr < address + width ? 'selected' : ''}
                    onClick={() => {
                      go(addr)
                      setWidth(1)
                    }}
                  >
                    {hex(b, 2).slice(2)}
                  </button>
                )
              })}
            </div>
          ))}
        </div>
      </div>
      <form
        className="editor"
        onSubmit={(e) => {
          e.preventDefault()
          if (valid && aligned && loaded && location === null) fork(Number(input))
        }}
      >
        <label>
          Width
          <select aria-label="Width" value={width} onChange={(e) => setWidth(Number(e.target.value))}>
            {[1, 2, 4].map((w) => (
              <option key={w} value={w}>
                u{w * 8}
              </option>
            ))}
          </select>
        </label>
        <label>
          Value
          <input
            aria-label="RAM value"
            value={input}
            onFocus={(e) => e.target.select()}
            aria-invalid={!valid}
            onChange={(e) => setEdit({ key, value: e.target.value })}
          />
        </label>
        <span className="grow" />
        <button
          className="primary"
          disabled={!valid || !aligned || !loaded || location !== null || s.running}
          title="Copy this timeline, patch RAM and continue"
        >
          <GitFork />
          Fork &amp; run
        </button>
      </form>
      {(!valid || !aligned || location !== null) && (
        <small className="validation">
          {location !== null
            ? validLocation
              ? 'Press Go to load this address.'
              : `Enter an address from 0 to ${hex(s.info.ramSize - 1)}.`
            : !aligned
              ? `The address must be a multiple of ${width}.`
              : `Enter a value from 0 to ${2 ** (width * 8) - 1}.`}
        </small>
      )}
    </div>
  )
}
