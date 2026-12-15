import { Engine, initSync } from './wasm/pixeltrace'
import moduleBytes from './wasm/pixeltrace_bg.wasm?bytes'
import harbor from '../programs/harbor.elf?bytes'
import harborMap from '../programs/harbor.json?raw'
import repeat from '../programs/repeat.elf?bytes'
import repeatMap from '../programs/repeat.json?raw'
import {
  guidePixel,
  width,
  MAX_ELF,
  MAX_MAP,
  type Branch,
  type Command,
  type Info,
  type Program,
  type Result,
  type Snapshot,
  type View,
} from './protocol'

import { Branches } from './Branches'

initSync({ module: moduleBytes as BufferSource })
const OFF = 0xffffffff

let session = 0,
  branches: Branches,
  info: Info,
  program: Program = 'harbor',
  filename = ''
let pixel = guidePixel,
  memory = 0,
  historySkip = 0
let running = false,
  timer: ReturnType<typeof setTimeout> | undefined
let brk: number | null = null,
  watch: number | null = null,
  reason: string | null = null
let undone: View['register'] = null
type Pair = { left: Branch; right: Branch }
let pending: Pair | undefined
const active = () => branches.entry().engine
const inspect = (engine = active()): View => JSON.parse(engine.page_view(pixel, memory, historySkip))

function result(engine: Engine): Result {
  const time = engine.time()
  engine.seek(engine.end())
  try {
    const { stats, patches, strideValue, stop, read } = inspect(engine)
    return { stats, patches, strideValue, stop, frame: engine.frame(), loaded: read?.value ?? null }
  } finally {
    engine.seek(time)
  }
}
// Only the bundled harbor binary has this known one-load loop.
function timingExperiment() {
  const original = branches.entry('Original').engine
  const { read, time } = inspect(original)
  const stride = info.stride
  if (program !== 'harbor' || !read || stride === null)
    throw Error('Select the bundled harbor program first.')
  function measure(cursor: number, address: number) {
    original.seek(cursor)
    const trial = original.fork(address, 4, width)
    try {
      trial.run(info.limit, OFF, OFF, false)
      return result(trial)
    } finally {
      trial.free()
    }
  }
  try {
    return {
      original: result(original),
      before: measure(read.id - 1, stride),
      after: measure(read.id, stride),
    }
  } finally {
    original.seek(time)
  }
}

function send(action: Snapshot['action'], pair?: Pair, error?: string) {
  const engine = active()
  const list = branches.list()
  const message: Snapshot = {
    ...inspect(),
    heat: engine.heatmap(),
    frame: engine.frame(),
    info,
    undone,
    program,
    filename,
    session,
    branches: list,
    branch: branches.active,
    running,
    reason,
    watch,
    brk,
    hasFork: list.length > 1,
    action,
    error,
  }
  if (pair) {
    if (pair.left === pair.right) throw Error('Select two different branches.')
    message.comparison = {
      left: branches.describe(pair.left),
      right: branches.describe(pair.right),
      original: result(branches.entry(pair.left).engine),
      experiment: result(branches.entry(pair.right).engine),
    }
  }
  if (action === 'timing' && !error) message.timing = timingExperiment()
  self.postMessage(message, { transfer: [message.heat.buffer, message.frame.buffer] })
}
function pause() {
  clearTimeout(timer)
  running = false
}
function batch(initial = false, resume = false) {
  const e = active()
  const count = Math.min(initial ? 4096 : 768, branches.budget())
  reason = e.run(count, brk ?? OFF, watch ?? OFF, resume) ?? null
  if (!reason && !branches.budget()) reason = 'Session event limit reached'
  if (reason) {
    pause()
    const finished = e.finished()
    const pair = finished ? pending : undefined
    if (finished) pending = undefined
    return send(initial ? 'load' : 'tick', pair)
  }
  if (!initial) send('tick')
  timer = setTimeout(() => batch(initial), initial ? 0 : 12)
}

// Construct and validate the replacement before changing the active session.
function install(next: Engine, source: Program, name: string) {
  let metadata: Info
  try {
    metadata = JSON.parse(next.info())
  } catch (error) {
    next.free()
    throw error
  }
  pause()
  branches?.free()
  branches = new Branches(next)
  program = source
  filename = name
  session++
  info = metadata
  pixel = program === 'harbor' ? guidePixel : program === 'repeat' ? 17 * 128 + 42 : 0
  memory = info.stride ?? info.screen + pixel
  historySkip = 0
  brk = watch = reason = undone = null
  pending = undefined
  running = true
  batch(true)
}
async function importElf(file: File, map?: File) {
  if (file.size > MAX_ELF) throw Error('ELF exceeds 2 MiB.')
  if (map && map.size > MAX_MAP) throw Error('Source map exceeds 128 KiB.')
  const binary = new Uint8Array(await file.arrayBuffer())
  const mapping = map ? await map.text() : ''
  return new Engine(binary, mapping)
}
function handle(cmd: Exclude<Command, { type: 'import' }>) {
  if (cmd.type === 'load') {
    const next = cmd.program === 'harbor' ? new Engine(harbor, harborMap) : new Engine(repeat, repeatMap)
    return install(next, cmd.program, cmd.program + '.elf')
  }
  if (
    !['select', 'points', 'inspect', 'compare', 'timing', 'return', 'rename', 'history'].includes(
      cmd.type,
    )
  )
    undone = null
  if (!['history', 'inspect', 'rename', 'points'].includes(cmd.type)) historySkip = 0
  if (cmd.type === 'select') pixel = cmd.pixel
  else if (cmd.type === 'inspect') memory = cmd.address
  else if (cmd.type === 'history') historySkip = cmd.skip
  else if (cmd.type === 'points') {
    brk = cmd.brk
    watch = cmd.watch
  } else if (cmd.type === 'rename') branches.rename(cmd.branch, cmd.name)
  else if (cmd.type === 'timing' || cmd.type === 'return') {
    pause()
    return send(cmd.type)
  } else if (cmd.type === 'compare') {
    pause()
    const left = cmd.left ?? 'Original'
    const right =
      cmd.right ??
      (branches.active === left ? branches.list().find((b) => b.id !== left)?.id : branches.active)
    if (!right) throw Error('No experiment')
    return send('compare', { left, right })
  } else {
    pause()
    const e = active()
    const resume = reason === 'Breakpoint'
    reason = null
    switch (cmd.type) {
      case 'run':
        if (e.finished()) e.seek(0)
        running = true
        return batch(false, resume)
      case 'pause':
        break
      case 'back':
        undone = inspect().register
        e.back()
        break
      case 'step':
        if (!branches.budget()) throw Error('Session event limit reached')
        e.step()
        break
      case 'reset':
        e.seek(0)
        break
      case 'seek':
      case 'jump':
        e.seek(cmd.time)
        break
      case 'find':
      case 'before': {
        const read = inspect().read
        if (!read || info.stride === null) throw Error('No recorded read of stride')
        e.seek(read.id - (cmd.type === 'before' ? 1 : 0))
        memory = info.stride
        break
      }
      case 'delete':
        branches.remove(cmd.branch)
        pending = undefined
        break
      case 'switch':
        branches.switch(cmd.branch)
        pending = undefined
        break
      case 'fork': {
        const parent = branches.active
        branches.fork(cmd.address, cmd.width, cmd.value)
        if (parent === 'Original') e.seek(e.end())
        pending = { left: parent, right: branches.active }
        running = true
        return batch()
      }
    }
  }
  send(cmd.type)
}

let request = 0
self.onmessage = async ({ data }: MessageEvent<Command>) => {
  try {
    if (data.type === 'import') {
      const id = ++request
      const candidate = await importElf(data.file, data.map)
      if (id !== request) {
        candidate.free()
        return
      }
      return install(candidate, 'custom', data.file.name)
    }
    if (data.type === 'load') request++
    handle(data)
  } catch (error) {
    if (data.type === 'import' || data.type === 'load') {
      self.postMessage({ error: String(error) })
    } else {
      pause()
      send(data.type, undefined, String(error))
    }
  }
}
