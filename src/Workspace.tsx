import { useEffect, useRef, useState } from 'react'
import { X, GitCompare } from 'lucide-react'
import { fmt, hex, MAX_BRANCHES, MAX_EVENTS, type Command, type Snapshot } from './protocol'
import { Editor } from './Editor'
export type Panel = 'elf' | 'branches' | 'editor'
type Props = {
  state: Snapshot
  send: (cmd: Command) => void
  close: () => void
  panel: Panel
  setPanel: (p: Panel) => void
  error: string
}

export function Workspace(props: Props) {
  const { state: s, panel, setPanel, close, send, error } = props
  const ref = useRef<HTMLDialogElement>(null)
  const [file, choose] = useState<File>()
  const [map, attach] = useState<File>()
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog className="tools" aria-label="Workspace" ref={ref} onCancel={close}>
      <div className="bar">
        {(
          [
            ['elf', 'Open ELF'],
            ['editor', 'C editor'],
            ['branches', 'Branches'],
          ] as const
        ).map(([key, label]) => (
          <button key={key} aria-pressed={panel === key} onClick={() => setPanel(key)}>
            {label}
          </button>
        ))}
        <div className="grow" />
        <button className="icon" aria-label="Close workspace" onClick={close}>
          <X />
        </button>
      </div>
      {error && (
        <p className="file-error" role="alert">
          {error}
        </p>
      )}
      <div className="tool-content">
        <div hidden={panel !== 'elf'}>
          <h2>Run a local RV32I program</h2>
          <p>
            ELF32 little-endian RISC-V executable, up to 2 MiB. Load segments must fit in 128 KiB RAM.
            The entry section must contain aligned RV32I code and fit in 16 KiB.
          </p>
          <p>
            Keep the symbol table and a writable <code>framebuffer</code> of 128 × 96 bytes. Optional{' '}
            <code>stride</code> and <code>harbor</code> symbols enable stride navigation and source pixel
            coordinates. A matching SHA-256 line map adds C locations.
          </p>
          <label>
            ELF file
            <input type="file" accept=".elf" onChange={(e) => choose(e.target.files?.[0])} />
          </label>
          <label>
            Source map (optional)
            <input type="file" accept=".json" onChange={(e) => attach(e.target.files?.[0])} />
          </label>
          <p>
            Runs locally for up to {fmt(s.info.limit)} events. A successful load replaces this session
            and its branches.
          </p>
          <button
            className="primary"
            disabled={!file}
            onClick={() => file && send({ type: 'import', file, map })}
          >
            Load ELF
          </button>
        </div>
        <div hidden={panel !== 'editor'}>
          <Editor load={(binary) => send({ type: 'import', file: binary })} />
        </div>
        {panel === 'branches' && <BranchList {...props} />}
      </div>
    </dialog>
  )
}
function BranchList({ state: s, send, close }: Props) {
  const [pair, setPair] = useState(['Original', s.branch === 'Original' ? s.branches[1]?.id : s.branch])
  const [remove, confirm] = useState<string>()
  const ids = pair.map((id, i) => s.branches.find((b) => b.id === id)?.id ?? s.branches[i]?.id)
  const bytes = s.branches.reduce((a, b) => a + b.bytes, 0)
  return (
    <>
      <h2>Session history</h2>
      <p>
        {s.branches.length} / {MAX_BRANCHES} branches ·{' '}
        {fmt(s.branches.reduce((a, b) => a + b.events, 0))} / {fmt(MAX_EVENTS)} stored events ·{' '}
        {(bytes / 1048576).toFixed(2)} MiB of trace buffers
      </p>
      {s.hasFork && (
        <div className="choose-pair">
          {ids.map((id, index) => (
            <select
              key={index}
              value={id}
              aria-label={index ? 'Right branch' : 'Left branch'}
              onChange={(e) => setPair(ids.map((old, k) => (k === index ? e.target.value : old)))}
            >
              {s.branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
          ))}
          <button
            className="primary"
            disabled={ids[0] === ids[1]}
            onClick={() => {
              send({ type: 'compare', left: ids[0], right: ids[1] })
              close()
            }}
          >
            <GitCompare />
            Compare pair
          </button>
        </div>
      )}
      {s.branches.map((b) => (
        <section key={b.id} className="branch-item" aria-label={b.name}>
          <div className="branch-title">
            <b>{b.name}</b>
            {s.branch === b.id ? (
              <span>Active</span>
            ) : (
              <button
                className="quiet"
                onClick={() => {
                  send({ type: 'switch', branch: b.id })
                  close()
                }}
              >
                Switch
              </button>
            )}
          </div>
          <div>
            {b.parentName ? b.parentName + ' · forked at #' + fmt(b.forkAt) : 'Protected root'} ·{' '}
            {fmt(b.events)} events · {fmt(b.bytes)} bytes
          </div>
          {b.edits.map((p) => (
            <div key={p.id}>
              #{fmt(p.id)} · {hex(p.addr)} · {p.width} B · {p.old} → {p.value}
            </div>
          ))}
          {b.parent && (
            <form
              onSubmit={(e) => {
                e.preventDefault()
                send({
                  type: 'rename',
                  branch: b.id,
                  name: String(new FormData(e.currentTarget).get('name')),
                })
              }}
            >
              <input
                name="name"
                aria-label="Branch name"
                defaultValue={b.name}
                maxLength={28}
                required
              />
              <button className="quiet">Rename</button>
              <button
                type="button"
                className="quiet danger"
                onClick={() => {
                  if (remove !== b.id) return confirm(b.id)
                  send({ type: 'delete', branch: b.id })
                  confirm(undefined)
                }}
              >
                {remove === b.id ? 'Confirm delete' : 'Delete'}
              </button>
            </form>
          )}
        </section>
      ))}
    </>
  )
}
