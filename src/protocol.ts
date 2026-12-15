export type BuiltIn = 'harbor' | 'repeat'
export type Program = BuiltIn | 'custom'
export type Branch = string
export const MAX_BRANCHES = 4
export const MAX_EVENTS = 500_000
export const MAX_ELF = 2 * 1024 * 1024
export const MAX_MAP = 128 * 1024
export type BranchInfo = {
  id: Branch
  name: string
  parent: Branch | null
  parentName: string | null
  forkAt: number
  edits: Patch[]
  bytes: number
  events: number
}
export type Command =
  | { type: 'load'; program: BuiltIn; guide?: boolean }
  | { type: 'import'; file: File; map?: File }
  | { type: 'rename'; branch: Branch; name: string }
  | { type: 'delete'; branch: Branch }
  | { type: 'compare'; left?: Branch; right?: Branch }
  | { type: 'history'; skip: number }
  | { type: 'select'; pixel: number }
  | { type: 'inspect'; address: number }
  | { type: 'jump' | 'seek'; time: number }
  | { type: 'points'; brk: number | null; watch: number | null }
  | { type: 'fork'; address: number; width: number; value: number }
  | { type: 'switch'; branch: Branch }
  | { type: 'run' | 'pause' | 'step' | 'back' | 'reset' | 'find' | 'before' | 'timing' | 'return' }

export type Info = {
  screen: number
  stride: number | null
  ramSize: number
  limit: number
  abi: string[]
  map: { file: string; source: string; sha256: string; rows: number[][] } | null
}
export type Stats = { writes: number; unique: number; overlaps: number; untouched: number }
export type Instruction = {
  pc: number
  asm: string
  line: number | null
  word: number
  modified: boolean
}
export type Write = Instruction & {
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
  cpuStop: string | null
  time: number
  end: number
  writes: Write[]
  writeCount: number
  writeStart: number
  stats: Stats
  code: Instruction[]
  read: (Omit<Instruction, 'asm'> & { id: number; value: number }) | null
  patches: Patch[]
  strideValue: number | null
  lastPc: number | null
  lastReg: number | null
  register: { index: number; old: number; value: number; id: number } | null
  access: { addr: number; width: number; value: number; write: boolean; old: number } | null
  memStart: number
  bytes: number[]
  pixel: number
  selected: number
}
export type Result = {
  loaded: number | null
  frame: Uint8Array
  stats: Stats
  patches: Patch[]
  strideValue: number | null
  stop: string | null
}
export type Compare = { original: Result; experiment: Result; left: BranchInfo; right: BranchInfo }
export type Snapshot = View & {
  info: Info
  heat: Uint8Array
  undo: { register: View['register'] } | null
  timing?: { original: Result; before: Result; after: Result }
  program: Program
  filename: string
  branches: BranchInfo[]
  session: number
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
