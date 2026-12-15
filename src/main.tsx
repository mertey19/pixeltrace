import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  BookOpen,
  Box,
  ChevronDown,
  Compass,
  Keyboard,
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
  type Program,
  type Snapshot,
  type Write,
} from './protocol'
import { Code, type Mode } from './Code'
import { Screen } from './Screen'
import { Inspector, type Drawer } from './Inspector'
import { Comparison } from './Compare'
import { Status, Timeline } from './Timeline'
import './styles.css'
import './debugger.css'

function Logo() {
  return (
    <div className="logo">
      <svg width="30" height="30" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
        <path d="M2 2h20v6H8v14H2z" />
        <path d="M12 12h18v6H18v12h-6z" />
        <path opacity=".58" d="M22 22h8v8h-8z" />
      </svg>
      PixelTrace
    </div>
  )
}
function App() {
  const ref = useRef<Worker | null>(null)
  const [state, setState] = useState<Snapshot>()
  const [error, setError] = useState('')
  useEffect(() => {
    const worker = new CpuWorker()
    ref.current = worker
    worker.onmessage = ({ data }: MessageEvent<Snapshot>) => {
      if (data.error) setError(data.error)
      if (data.info) setState(data)
    }
    worker.onerror = (e) => setError(e.message || 'Worker failed to load')
    worker.postMessage({ type: 'load', program: 'harbor' })
    return () => worker.terminate()
  }, [])
  return state ? (
    <DebuggerUI
      state={state}
      post={(cmd) => ref.current?.postMessage(cmd)}
      error={error}
      dismiss={() => setError('')}
    />
  ) : (
    <main className="loading">
      <Logo />
      {error || 'Executing harbor.elf…'}
    </main>
  )
}

const help = [
  ['Space', 'Run or pause. Run restarts a halted branch.'],
  ['→ / ←', 'Step one event forward or back.'],
  ['R', 'Reset the cursor to the start of this branch.'],
  ['M / G', 'Toggle RAM or registers.'],
  ['Arrow keys', 'Move a focused pixel selection.'],
  ['Enter', 'Seek after editing the timeline event number.'],
  ['Esc', 'Dismiss a dialog or exit the guide.'],
]
const prompts = [
  'Select the marked pixel (63, 64) in the framebuffer.',
  'Two stores reached this byte. Jump to either write to inspect the C line.',
  'The store identifies the writer. Find the stride read to investigate the row spacing.',
  'The CPU already loaded 127. Go back to just before the load.',
  'Set the RAM value to 128, then fork and run. The original stays intact.',
  'Compare the two frames. Toggle Pixel diff to see which colors changed.',
]
type Props = { state: Snapshot; post: (cmd: Command) => void; error: string; dismiss: () => void }
function DebuggerUI({ state: s, post, error, dismiss }: Props) {
  const [mode, setMode] = useState<Mode>('write')
  const [drawer, setDrawer] = useState<Drawer>(null)
  const [address, editAddress] = useState(s.info.stride ?? s.info.screen + s.pixel)
  const [width, setWidth] = useState(s.info.stride !== null ? 4 : 1)
  const [guide, setGuide] = useState(-1)
  const [tab, setTab] = useState<'screen' | 'code'>('screen')
  const keys = useRef<HTMLDialogElement>(null)
  const comparing = !!s.comparison
  const focus = mode === 'write' ? (s.writes.at(-1)?.id ?? null) : null

  function setAddress(a: number) {
    editAddress(a)
    post({ type: 'inspect', address: a })
  }
  function send(cmd: Command) {
    if (['run', 'step', 'back', 'reset', 'seek', 'switch'].includes(cmd.type)) setMode('cpu')
    if (cmd.type === 'switch') setDrawer(null)
    post(cmd)
  }
  function load(program: Program) {
    setDrawer(null)
    setTab('screen')
    setGuide(-1)
    setMode('write')
    post({ type: 'load', program })
  }
  useEffect(() => {
    if (s.action === 'load') {
      editAddress(s.info.stride ?? s.info.screen + s.pixel)
      setWidth(s.info.stride !== null ? 4 : 1)
    }
    if (s.comparison && guide >= 0) setGuide(5)
  }, [s.action, s.comparison, s.info, s.pixel, guide])
  function pick(pixel: number) {
    setMode('write')
    if (guide === 0 && pixel === guidePixel) setGuide(1)
    post({ type: 'select', pixel })
  }
  function jump(w: Write) {
    setMode('write')
    setTab('code')
    if (guide === 1) setGuide(2)
    post({ type: 'jump', time: w.id })
  }
  function find() {
    setMode('read')
    setTab('code')
    setDrawer(null)
    editAddress(s.info.stride!)
    setWidth(4)
    if (guide >= 0) setGuide(3)
    post({ type: 'find' })
  }
  function before() {
    setMode('before')
    setDrawer('memory')
    editAddress(s.info.stride!)
    setWidth(4)
    if (guide >= 0) setGuide(4)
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
    setGuide(-1)
    post({ type: 'switch', branch })
    post({ type: 'seek', time: 0xffffffff })
  }
  function demo() {
    if (guide >= 0) {
      setGuide(-1)
      return
    }
    if (s.program !== 'harbor') load('harbor')
    else {
      post({ type: 'switch', branch: 'Original' })
      post({ type: 'seek', time: 0xffffffff })
      post({ type: 'points', brk: null, watch: null })
      post({ type: 'select', pixel: guidePixel })
    }
    setGuide(0)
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
      if (e.ctrlKey || e.metaKey || e.altKey || keys.current?.open) return
      if (e.key === 'Escape') {
        setGuide(-1)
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
    <div className={'app' + (guide >= 0 ? ' guiding' : '')}>
      <header className={comparing ? 'comparing' : ''}>
        <Logo />
        <div className="divider" />
        <label className="program">
          <Box />
          <select
            aria-label="Program"
            value={s.program}
            onChange={(e) => load(e.target.value as Program)}
          >
            <option value="harbor">harbor.elf</option>
            <option value="repeat">repeat.elf</option>
          </select>
          <ChevronDown />
        </label>
        {!comparing && (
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
        )}
        <div className="header-right">
          <button
            className="icon keys"
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts"
            onClick={() => keys.current?.showModal()}
          >
            <Keyboard />
          </button>
          <button className="guided" aria-pressed={guide >= 0} onClick={demo}>
            <Compass />
            {guide >= 0 ? 'Exit guide' : 'Guided demo'}
          </button>
        </div>
      </header>
      {error && (
        <div role="alert" className="guide">
          {error}
          <button onClick={dismiss}>
            <X />
          </button>
        </div>
      )}
      {guide >= 0 && (
        <aside className="guide">
          <BookOpen />
          <strong>Step {guide + 1} / 6</strong>
          <span>{prompts[guide]}</span>
          {guide === 0 && (
            <button onClick={() => pick(guidePixel)}>
              Select pixel <ArrowRight />
            </button>
          )}
          {guide === 1 && !!s.writes.length && (
            <button onClick={() => jump(s.writes.at(-1)!)}>
              Jump to write <ArrowRight />
            </button>
          )}
          {guide === 2 && (
            <button onClick={find}>
              Find stride read <ArrowRight />
            </button>
          )}
          {guide === 3 && (
            <button onClick={before}>
              Before load <ArrowRight />
            </button>
          )}
        </aside>
      )}
      {s.comparison ? (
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
            <Screen state={s} send={send} focus={focus} pick={pick} jump={jump} />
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
                send={send}
                address={address}
                setAddress={setAddress}
                width={width}
                setWidth={setWidth}
                fork={fork}
              />
            </section>
          </main>
          <Timeline state={s} send={send} />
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
          Click the gutter beside an instruction to set a breakpoint. Watchpoint pauses after a store
          touches the selected byte.
        </p>
      </dialog>
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
