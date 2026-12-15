import { Engine, initSync } from './wasm/pixeltrace'
import moduleBytes from './wasm/pixeltrace_bg.wasm?bytes'
import harbor from '../programs/harbor.elf?bytes'
import harborMap from '../programs/harbor.json?raw'
import repeat from '../programs/repeat.elf?bytes'
import repeatMap from '../programs/repeat.json?raw'
import {
  guidePixel,
  type Branch,
  type Command,
  type Info,
  type Program,
  type Result,
  type Snapshot,
  type View,
} from './protocol'

initSync({ module: moduleBytes as BufferSource })
const OFF = 0xffffffff
let original: Engine, experiment: Engine | undefined, info: Info
let branch: Branch = 'Original',
  program: Program = 'harbor'
let pixel = guidePixel,
  memory = 0
let running = false,
  timer: ReturnType<typeof setTimeout> | undefined
let brk: number | null = null,
  watch: number | null = null
let reason: string | null = null,
  pendingCompare = false
const active = () => (branch === 'Original' ? original : experiment!)
const inspect = (engine = active()): View => JSON.parse(engine.view(pixel, memory))
function result(engine: Engine): Result {
  const { time, end } = inspect(engine)
  engine.seek(end)
  const { stats, patches, strideValue, stop } = inspect(engine)
  const frame = engine.frame()
  engine.seek(time)
  return { stats, patches, strideValue, stop, frame }
}
function send(action: Snapshot['action'], compare = false, error?: string) {
  const view = inspect()
  const frame = active().frame()
  const message: Snapshot = {
    ...view,
    info,
    frame,
    program,
    branch,
    running,
    reason,
    watch,
    brk,
    hasFork: !!experiment,
    action,
    error,
  }
  if (compare && experiment) {
    message.comparison = { original: result(original), experiment: result(experiment) }
  }
  self.postMessage(message)
}
function pause() {
  clearTimeout(timer)
  running = false
}
function batch(initial = false, resume = false) {
  reason = active().run(initial ? 4096 : 768, brk ?? OFF, watch ?? OFF, resume) ?? null
  if (reason) {
    pause()
    const compare = pendingCompare && !!inspect().stop
    if (compare) pendingCompare = false
    send(initial ? 'load' : 'tick', compare)
    return
  }
  if (!initial) send('tick')
  timer = setTimeout(() => batch(initial), initial ? 0 : 12)
}
function handle(cmd: Command) {
  if (cmd.type === 'load') {
    pause()
    original?.free()
    experiment?.free()
    experiment = undefined
    branch = 'Original'
    program = cmd.program
    original = program === 'harbor' ? new Engine(harbor, harborMap) : new Engine(repeat, repeatMap)
    pixel = program === 'harbor' ? guidePixel : 17 * 128 + 42
    info = JSON.parse(original.info())
    memory = info.stride ?? info.screen + pixel
    brk = watch = null
    pendingCompare = false
    running = true
    return batch(true)
  }
  if (cmd.type === 'select') pixel = cmd.pixel
  else if (cmd.type === 'inspect') memory = cmd.address
  else if (cmd.type === 'points') {
    brk = cmd.brk
    watch = cmd.watch
  } else if (cmd.type === 'compare') {
    pause()
    send('compare', true)
    return
  } else {
    pause()
    const e = active()
    const resume = reason === 'Breakpoint'
    reason = null
    switch (cmd.type) {
      case 'run': {
        const current = inspect()
        if (current.stop && current.time === current.end) e.seek(0)
        running = true
        return batch(false, resume)
      }
      case 'pause':
        break
      case 'back':
        e.back()
        break
      case 'step':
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
      case 'switch':
        if (cmd.branch === 'Experiment' && !experiment) throw Error('No experiment')
        branch = cmd.branch
        pendingCompare = false
        break
      case 'fork': {
        const next = e.fork(cmd.address, cmd.width, cmd.value)
        experiment?.free()
        experiment = next
        if (branch === 'Original') original.seek(inspect(original).end)
        branch = 'Experiment'
        pendingCompare = running = true
        return batch()
      }
    }
  }
  send(cmd.type)
}
self.onmessage = (message: MessageEvent<Command>) => {
  try {
    handle(message.data)
  } catch (error) {
    pause()
    if (original) send(message.data.type, false, String(error))
    else self.postMessage({ error: String(error) })
  }
}
