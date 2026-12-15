import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  Box,
  ChevronDown,
  Compass,
  Keyboard,
  FolderOpen,
  Pause,
  Play,
  RotateCcw,
  StepBack,
  StepForward,
  X,
} from 'lucide-react'
import CpuWorker from './worker?worker&inline'
import {
  guidePixel,
  type Branch,
  type Command,
  type BuiltIn,
  type Snapshot,
  type Write,
} from './protocol'
import { Code, type Mode } from './Code'
import { Guide } from './Guide'
import { Screen } from './Screen'
import { Inspector, type Drawer } from './Inspector'
import { Comparison } from './Compare'
import { Status, Timeline } from './Timeline'
import './styles.css'
import './debugger.css'

import { Brand } from './Identity'
import './layout.css'
import { Timing } from './Timing'
import './arcade.css'
import { Workspace, type Panel } from './Workspace'
import './workspace.css'
function App() {
  const ref = useRef<Worker | null>(null)
  const guideOnLoad = useRef(false)
  const [state, setState] = useState<Snapshot>()
  const [error, setError] = useState('')
  useEffect(() => {
    const worker = new CpuWorker()
    ref.current = worker
    worker.onmessage = ({ data }: MessageEvent<Snapshot>) => {
      if (data.error || data.action === 'load') setError(data.error ?? '')
      if (data.info) setState(data)
    }
    worker.onerror = (e) => setError(e.message || 'Worker failed to load')
    worker.postMessage({ type: 'load', program: 'harbor' })
    return () => worker.terminate()
  }, [])
  return state ? (
    <DebuggerUI
      key={state.session}
      state={state}
      startGuided={guideOnLoad.current}
      post={(cmd) => {
        if (cmd.type === 'load' || cmd.type === 'import')
          guideOnLoad.current = cmd.type === 'load' && !!cmd.guide
        ref.current?.postMessage(cmd)
      }}
      error={error}
      dismiss={() => setError('')}
    />
  ) : (
    <main className="loading">
      <Brand />
      {error || 'Executing harbor.elf…'}
    </main>
  )
}

const help = [
  ['Space', 'Run or pause'],
  ['← / →', 'Step back or forward'],
  ['R', 'Rewind to the start'],
  ['M', 'Show or hide RAM'],
  ['G', 'Show or hide registers'],
  ['Arrow keys', 'Move the selection when the canvas has focus'],
  ['Enter', 'Jump to the event number you entered'],
  ['Esc', 'Close the dialog or exit the guide'],
]
type Props = {
  startGuided: boolean
  state: Snapshot
  post: (cmd: Command) => void
  error: string
  dismiss: () => void
}
function DebuggerUI({ startGuided, state: s, post, error, dismiss }: Props) {
  const [panel, setPanel] = useState<Panel | null>(null)
  const [wide, setWide] = useState(() => window.matchMedia('(min-width: 1120px)').matches)
  useEffect(() => {
    const query = window.matchMedia('(min-width: 1120px)')
    function changed() {
      setWide(query.matches)
    }
    query.addEventListener('change', changed)
    return () => query.removeEventListener('change', changed)
  }, [])
  const controls = (
    <nav>
      <button
        className="primary run"
        title="Run / pause (Space)"
        onClick={() => send({ type: s.running ? 'pause' : 'run' })}
      >
        {s.running ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        {s.running ? 'Pause' : 'Run'}
      </button>
      <button
        title="Step (→)"
        onClick={() => send({ type: 'step' })}
        disabled={!!s.stop && s.time === s.end}
      >
        <StepForward />
        Step
      </button>
      <button title="Back (←)" onClick={() => send({ type: 'back' })} disabled={!s.time}>
        <StepBack />
        Back
      </button>
      <button title="Reset (R)" onClick={() => send({ type: 'reset' })}>
        <RotateCcw />
        Reset
      </button>
    </nav>
  )
  const [mode, setMode] = useState<Mode>('write')
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [address, editAddress] = useState(s.info.stride ?? s.info.screen + s.pixel)
  const [width, setWidth] = useState(s.info.stride !== null ? 4 : 1)
  const [guiding, setGuiding] = useState(startGuided)
  const [tab, setTab] = useState<'screen' | 'code'>('screen')
  const keys = useRef<HTMLDialogElement>(null)
  const comparing = !!s.comparison || !!s.timing
  const focus = mode === 'write' ? (s.writes.at(-1)?.id ?? null) : null

  function setAddress(a: number) {
    editAddress(a)
    post({ type: 'inspect', address: a })
  }
  function send(cmd: Command) {
    if (['run', 'step', 'back', 'reset', 'seek', 'switch'].includes(cmd.type)) setMode('cpu')
    if (cmd.type === 'switch' || cmd.type === 'delete') setDrawer(null)
    if (error) dismiss()
    post(cmd)
  }
  function load(program: BuiltIn) {
    setDrawer(null)
    setTab('screen')
    setGuiding(false)
    setMode('write')
    post({ type: 'load', program })
  }

  function pick(pixel: number) {
    setMode('write')
    post({ type: 'select', pixel })
  }
  function jump(w: Write) {
    setMode('write')
    setTab('code')
    post({ type: 'jump', time: w.id })
  }
  function find() {
    setMode('read')
    setTab('code')
    setDrawer(null)
    editAddress(s.info.stride!)
    setWidth(4)
    post({ type: 'find' })
  }
  function before() {
    setMode('before')
    setDrawer('memory')
    editAddress(s.info.stride!)
    setWidth(4)
    post({ type: 'before' })
  }
  function fork(value: number) {
    setMode('cpu')
    setDrawer(null)
    post({ type: 'fork', address, width, value })
  }
  function close(branch: Branch) {
    setMode('write')
    setDrawer(null)
    setTab('screen')
    setGuiding(false)
    post({ type: 'switch', branch })
    post({ type: 'seek', time: 0xffffffff })
  }
  function startGuide() {
    if (s.program !== 'harbor') return post({ type: 'load', program: 'harbor', guide: true })
    else {
      post({ type: 'switch', branch: 'Original' })
      post({ type: 'seek', time: 0xffffffff })
      post({ type: 'points', brk: null, watch: null })
      post({ type: 'select', pixel: guidePixel })
    }
    setGuiding(true)
    setMode('write')
    setDrawer(null)
    setTab('screen')
  }
  function toggle(d: Drawer) {
    setDrawer(drawer === d ? null : d)
    setTab('code')
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey || keys.current?.open || panel) return
      if (e.key === 'Escape') {
        setGuiding(false)
        return
      }
      if (comparing || (e.target as HTMLElement).closest('input,select,textarea,dialog')) return
      const command = (
        { ' ': s.running ? 'pause' : 'run', ArrowRight: 'step', ArrowLeft: 'back', r: 'reset' } as const
      )[e.key as ' ' | 'ArrowLeft' | 'ArrowRight' | 'r']
      if (command) {
        e.preventDefault()
        send({ type: command })
      }
      if (e.key === 'm') toggle('memory')
      if (e.key === 'g') toggle('registers')
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  })
  return (
    <div className={'app' + (guiding ? ' guiding' : '')}>
      <header className={comparing ? 'comparing' : ''}>
        <Brand />
        <div className="divider" />
        <label className="program">
          <Box />
          <select
            aria-label="Program"
            value={s.program}
            onChange={(e) => load(e.target.value as BuiltIn)}
          >
            {s.program === 'custom' && <option value="custom">{s.filename}</option>}
            <option value="harbor">harbor.elf</option>
            <option value="repeat">repeat.elf</option>
          </select>
          <ChevronDown />
        </label>
        {!comparing && (
          <button
            aria-label="Open ELF or C"
            className="open-program"
            title="Open ELF or compile C"
            onClick={() => {
              dismiss()
              setPanel('elf')
            }}
          >
            <FolderOpen />
            <span>Open</span>
          </button>
        )}
        {!comparing && !wide && controls}
        {wide && !comparing && (
          <div className="arc-lights">
            <b aria-hidden="true" /> RV32I <span>{s.info.ramSize / 1024} KiB RAM</span>
          </div>
        )}
        <div className="header-right">
          {s.program === 'harbor' && !comparing && (
            <button
              className="timing-trigger subtle"
              onClick={() => send({ type: 'timing' })}
              disabled={s.running}
            >
              Patch before vs after
            </button>
          )}
          <button
            className="icon keys"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            onClick={() => keys.current?.showModal()}
          >
            <Keyboard />
          </button>
          {s.program !== 'custom' && (
            <button
              className="guided"
              aria-pressed={guiding}
              onClick={guiding ? () => setGuiding(false) : startGuide}
            >
              <Compass />
              {guiding ? 'Exit guide' : 'Guided demo'}
            </button>
          )}
        </div>
      </header>
      {panel && (
        <Workspace
          panel={panel}
          setPanel={setPanel}
          state={s}
          send={send}
          error={error}
          close={() => {
            setPanel(null)
            dismiss()
          }}
        />
      )}
      {error && !panel && (
        <div role="alert" className="guide">
          {error}
          <button onClick={dismiss}>
            <X />
          </button>
        </div>
      )}
      {guiding && !s.timing && s.program === 'harbor' && (
        <Guide
          state={s}
          mode={mode}
          editingStride={drawer === 'memory' && address === s.info.stride && width === 4}
          restart={startGuide}
        />
      )}
      {s.timing ? (
        <Timing data={s.timing} close={() => send({ type: 'return' })} />
      ) : s.comparison ? (
        <Comparison data={s.comparison} initial={s.pixel} close={close} />
      ) : (
        <>
          <div className="tabs">
            <button aria-pressed={tab === 'screen'} onClick={() => setTab('screen')}>
              Framebuffer
            </button>
            <button aria-pressed={tab === 'code'} onClick={() => setTab('code')}>
              Code &amp; RAM
            </button>
          </div>
          <main className="workspace" data-tab={tab}>
            <Screen
              controls={wide ? controls : null}
              state={s}
              send={send}
              focus={focus}
              pick={pick}
              jump={jump}
            />
            <section className={'panel right' + (drawer ? ' open' : '')}>
              <Code
                state={s}
                mode={mode}
                send={send}
                find={find}
                before={before}
                clear={() => setMode('cpu')}
                visible={tab === 'code'}
              />
              <Inspector
                state={s}
                drawer={drawer}
                setDrawer={setDrawer}
                address={address}
                setAddress={setAddress}
                width={width}
                setWidth={setWidth}
                fork={fork}
              />
            </section>
          </main>
          <Timeline
            manage={() => {
              dismiss()
              setPanel('branches')
            }}
            state={s}
            send={send}
          />
          <Status state={s} />
        </>
      )}
      <dialog ref={keys} className="help">
        <div className="bar">
          <h2>
            <Keyboard />
            Keyboard shortcuts
          </h2>
          <div className="grow" />
          <button className="icon" aria-label="Close shortcuts" onClick={() => keys.current?.close()}>
            <X />
          </button>
        </div>
        {help.map(([key, text]) => (
          <div className="key-row" key={key}>
            <kbd>{key}</kbd>
            {text}
          </div>
        ))}
        <p>
          Click beside an assembly address to break before it runs. Use Watchpoint to pause after a write
          to the selected pixel.
        </p>
      </dialog>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
