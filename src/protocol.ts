export type Program = 'harbor' | 'repeat'
export type Branch = 'Original' | 'Experiment'
export type Command =
  | { type: 'load'; program: Program }
  | { type: 'select'; pixel: number }
  | { type: 'inspect'; address: number }
  | { type: 'jump' | 'seek'; time: number }
  | { type: 'points'; brk: number | null; watch: number | null }
  | { type: 'fork'; address: number; width: number; value: number }
  | { type: 'switch'; branch: Branch }
  | { type: 'run' | 'pause' | 'step' | 'back' | 'reset' | 'find' | 'before' | 'compare' }

export type Info = {
  screen: number
  stride: number | null
  ramSize: number
  abi: string[]
  map: { file: string; source: string; sha256: string; rows: number[][] } | null
}
export type Stats = { writes: number; unique: number; overlaps: number; untouched: number }
export type Instruction = { pc: number; asm: string; line: number | null; word: number }
export type Write = Omit<Instruction, 'word'> & {
  id: number
  old: number
  value: number
  src: number | null
  addr: number
  width: number
}
export type Patch = { id: number; addr: number; old: number; value: number; width: number }
export type View = {
  pc: number
  regs: number[]
  stop: string | null
  time: number
  end: number
  writes: Write[]
  stats: Stats
  code: Instruction[]
  read: { id: number; pc: number; value: number } | null
  patches: Patch[]
  strideValue: number | null
  lastPc: number | null
  lastReg: number | null
  access: { addr: number; width: number; value: number; write: boolean; old: number } | null
  memStart: number
  bytes: number[]
  pixel: number
  selected: number
}
export type Result = {
  frame: Uint8Array
  stats: Stats
  patches: Patch[]
  strideValue: number | null
  stop: string | null
}
export type Compare = { original: Result; experiment: Result }
export type Snapshot = View & {
  info: Info
  program: Program
  branch: Branch
  hasFork: boolean
  frame: Uint8Array
  running: boolean
  reason: string | null
  brk: number | null
  watch: number | null
  comparison?: Compare
  action: Command['type'] | 'tick'
  error?: string
}
export const width = 128,
  height = 96
export const guidePixel = 64 * width + 63
export const coords = (p: number) => `(${p % width}, ${Math.floor(p / width)})`
export const hex = (n: number, digits = 4) => '0x' + n.toString(16).toUpperCase().padStart(digits, '0')
export const fmt = (n: number) => n.toLocaleString('en-US')
