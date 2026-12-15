import { useEffect, useRef, useState } from 'react'
import Compiler from './compiler?worker&inline'
import tiles from '../firmware/tiles.c?raw'

// The draft and selected local file live only for the lifetime of this tab.
let draft = tiles
let tools: File | undefined
export function Editor({ load }: { load: (file: File) => void }) {
  const [source, edit] = useState(draft)
  const [archive, choose] = useState(tools)
  const [busy, setBusy] = useState(false)
  const [binary, setBinary] = useState<File>()
  const [error, setError] = useState('')
  const worker = useRef<Worker | null>(null)
  const timeout = useRef<number>(0)
  function stop() {
    worker.current?.terminate()
    worker.current = null
    clearTimeout(timeout.current)
  }
  useEffect(() => stop, [])
  function compile() {
    stop()
    setBusy(true)
    setError('')
    setBinary(undefined)
    const child = new Compiler()
    worker.current = child
    function finish(message: string) {
      stop()
      setBusy(false)
      setError(message)
    }
    child.onerror = (e) => finish(e.message || 'Compiler worker failed')
    child.onmessage = ({ data }) => {
      if (data.elf) setBinary(new File([data.elf], 'program.elf'))
      finish(data.error ?? '')
    }
    timeout.current = window.setTimeout(() => finish('Compilation exceeded 45 seconds.'), 45000)
    child.postMessage({ source, archive })
  }
  function download(file: File) {
    const link = document.createElement('a')
    link.href = URL.createObjectURL(file)
    link.download = file.name
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 1000)
  }
  return (
    <>
      <h2>Freestanding C · RV32I</h2>
      <p>
        Choose the optional compiler archive described in the README. GCC, the assembler and the linker
        run in an isolated worker with no upload. Startup code, stdint.h and the linker script are
        provided.
      </p>
      <label>
        Compiler archive {archive && '· ' + archive.name}
        <input
          type="file"
          accept=".gz"
          disabled={busy}
          onChange={(e) => {
            tools = e.target.files?.[0]
            choose(tools)
            setBinary(undefined)
          }}
        />
      </label>
      <textarea
        aria-label="C source"
        spellCheck={false}
        disabled={busy}
        maxLength={32768}
        value={source}
        onChange={(e) => {
          draft = e.target.value
          edit(draft)
          setBinary(undefined)
          setError('')
        }}
      />
      {error && <pre role="alert">{error}</pre>}
      <div className="compile-actions">
        <button className="primary" disabled={!archive || !source || busy} onClick={compile}>
          {busy ? 'Compiling…' : 'Compile C'}
        </button>
        {busy && (
          <button
            className="quiet"
            onClick={() => {
              stop()
              setBusy(false)
            }}
          >
            Cancel
          </button>
        )}
        {binary && (
          <>
            <button className="quiet" onClick={() => download(binary)}>
              Save ELF
            </button>
            <button className="primary" onClick={() => load(binary)}>
              Run ELF
            </button>
          </>
        )}
      </div>
      <p>
        Run ELF replaces the current session. The editor emits an ELF with symbols and no C line map.
      </p>
    </>
  )
}
