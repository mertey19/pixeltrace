import { useLayoutEffect, useRef } from 'react'
import { ArrowLeftToLine, Braces, ChevronRight, Cpu, Search, X } from 'lucide-react'
import { fmt, hex, type Command, type Snapshot } from './protocol'
export type Mode = 'write' | 'read' | 'before' | 'cpu'
const token =
  /(#[a-z]+|<stdint\.h>|"[^"]+"|\b(?:volatile|const|unsigned|int|for|enum|if|return|uint\d+_t|_Alignas|__attribute__|section)\b|\b(?:WIDTH|HEIGHT|\d+)\b|\b(?:main|stride|pitch|framebuffer)\b)/g
function syntax(code: string) {
  return code.split(token).map((part, i) => {
    if (!(i % 2)) return part
    const cls = /^["<]/.test(part)
      ? 'string'
      : /^(\d|WIDTH|HEIGHT)/.test(part)
        ? 'literal'
        : /^(stride|pitch|framebuffer)$/.test(part)
          ? 'symbol'
          : part === 'main'
            ? 'function'
            : 'keyword'
    return (
      <span className={cls} key={i}>
        {part}
      </span>
    )
  })
}
function assembly(asm: string) {
  const [op, ...args] = asm.split(' ')
  return (
    <>
      <span className="mnemonic">{op}</span>
      <span>
        {args
          .join(' ')
          .split(/(0x[a-f0-9]+|-?\b\d+\b)/g)
          .map((v, i) =>
            i % 2 ? (
              <span className="literal" key={i}>
                {v}
              </span>
            ) : (
              v
            ),
          )}
      </span>
    </>
  )
}

type Props = {
  state: Snapshot
  mode: Mode
  send: (cmd: Command) => void
  find: () => void
  before: () => void
  clear: () => void
  visible: boolean
}
export function Code({ state: s, mode, send, find, before, clear, visible }: Props) {
  const writer = mode === 'write' ? s.writes.at(-1) : undefined
  const read = mode === 'read' ? s.read : null
  const pc = writer?.pc ?? read?.pc ?? s.pc
  const live = s.code.find((i) => i.pc === pc)
  const recorded = writer ?? read
  const line = recorded && recorded.word !== live?.word ? null : live?.line
  const findRead = s.info.stride !== null && (
    <button className="find" onClick={find} disabled={!s.read}>
      <Search /> Find stride read
    </button>
  )
  const source = useRef<HTMLDivElement>(null)
  const asm = useRef<HTMLDivElement>(null)
  const map = s.info.map
  useLayoutEffect(() => {
    const adjust = (block: HTMLDivElement | null) => {
      const row = block?.querySelector<HTMLElement>('.current')
      if (row && block) block.scrollTop = row.offsetTop - (block.clientHeight - row.offsetHeight) / 2
    }
    const watcher = new ResizeObserver((items) =>
      items.forEach((item) => adjust(item.target as HTMLDivElement)),
    )
    for (const block of [source.current, asm.current]) {
      adjust(block)
      if (block) watcher.observe(block)
    }
    return () => watcher.disconnect()
  }, [pc, line, s.program, visible, mode])

  return (
    <>
      {map && (
        <div className="source-pane code-pane">
          <div className="bar">
            <h2>
              <Braces />
              {map.file}
            </h2>
            <span className="map-label" title={map.sha256}>
              {s.program === 'custom' ? 'Source map' : 'DWARF 4'}
            </span>
            <div className="grow" />
            {findRead}
          </div>
          <div className="code source" ref={source}>
            {map.source
              .trimEnd()
              .split('\n')
              .map((text, index) => (
                <div className={'source-row' + (line === index + 1 ? ' current' : '')} key={index}>
                  <span className="line-num">{index + 1}</span>
                  <code>{syntax(text)}</code>
                </div>
              ))}
          </div>
        </div>
      )}
      <div className={'asm-pane code-pane' + (!map ? ' only' : '')}>
        <div className="bar">
          <h2>
            <Cpu />
            Disassembly
          </h2>
          <span className="dim mono">RV32I</span>
          <div className="grow" />
          {writer || read ? (
            <button onClick={clear} className="link-focus" title="Return to the CPU's current PC">
              {writer ? 'Write' : 'Read'} #{fmt((writer ?? read)!.id)}
              <X size={13} />
            </button>
          ) : (
            <span className="pc">PC {hex(s.pc)}</span>
          )}
        </div>
        {!map && findRead && <div className="asm-tools">{findRead}</div>}
        {recorded && live && recorded.word !== live.word && (
          <div className="recorded-note">
            Recorded #{fmt(recorded.id)} ·{' '}
            {recorded.modified
              ? 'Modified instruction'
              : recorded.line
                ? map?.file + ':' + recorded.line
                : hex(recorded.word, 8)}
          </div>
        )}
        {read && (
          <div className="read-notice">
            <span>
              <b>stride</b> at {hex(s.info.stride!)} →{' '}
              {s.lastReg !== null && <>{s.info.abi[s.lastReg]} = </>}
              <strong>{read.value}</strong>
            </span>
            <button className="primary" onClick={before}>
              <ArrowLeftToLine />
              Before load
            </button>
          </div>
        )}
        <div className="code asm" ref={asm}>
          {s.code.map((i) => (
            <div key={i.pc} className={'asm-row' + (pc === i.pc ? ' current' : '')}>
              <button
                title={`Toggle breakpoint at ${hex(i.pc)}`}
                aria-label={`Breakpoint at ${hex(i.pc)}`}
                className="breakpoint"
                aria-pressed={s.brk === i.pc}
                onClick={() =>
                  send({ type: 'points', watch: s.watch, brk: s.brk === i.pc ? null : i.pc })
                }
              >
                {s.brk === i.pc ? <i /> : pc === i.pc ? <ChevronRight /> : <i />}
              </button>
              <span className="address">{hex(i.pc)}</span>
              <code>{assembly(i.asm)}</code>
              <span className="word">{hex(i.word, 8).slice(2)}</span>
              <span className="loc">{i.line ? 'L' + i.line : ''}</span>
              {i.modified && <span className="modified-word">Modified instruction</span>}
            </div>
          ))}
        </div>
      </div>
    </>
  )
}
