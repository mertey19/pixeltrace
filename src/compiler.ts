// Optional offline worker. Only the pinned Emscripten release can supply executable code.
import header from '../firmware/stdint.h?raw'
import startup from '../firmware/start.S?raw'
import linker from '../firmware/link.ld?raw'

const digest = '65c815904b29c7ac3fe942ecd1716748895f660b0087277857a21376e8acb5c7'
const decode = new TextDecoder()
type Files = Map<string, Uint8Array>
async function unpack(file: File): Promise<Files> {
  if (file.size !== 64374131) throw Error('Choose the supported riscv-wasm-toolchain.tar.gz archive.')
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  const actual = Array.from(new Uint8Array(hash), (v) => v.toString(16).padStart(2, '0')).join('')
  if (actual !== digest) throw Error('Compiler archive SHA-256 mismatch.')
  const stream = file.stream().pipeThrough(new DecompressionStream('gzip')).getReader()
  let chunk: Uint8Array = new Uint8Array()
  async function take(size: number, keep = true) {
    const bytes = new Uint8Array(keep ? size : 0)
    let cursor = 0
    while (cursor < size) {
      if (!chunk.length) {
        const next = await stream.read()
        if (next.done) throw Error('Truncated toolchain')
        chunk = next.value
      }
      const count = Math.min(size - cursor, chunk.length)
      if (keep) bytes.set(chunk.subarray(0, count), cursor)
      cursor += count
      chunk = chunk.subarray(count)
    }
    return bytes
  }
  const files: Files = new Map()
  try {
    while (files.size < 6) {
      const record = await take(512)
      if (!record[0]) throw Error('Missing compiler files')
      const name = decode.decode(record.subarray(0, 100)).split('\0')[0].replace(/^\.\//, '')
      const size = parseInt(decode.decode(record.subarray(124, 136)), 8)
      const keep = /^(cc1|riscv-as|riscv-ld)\.(js|wasm)$/.test(name)
      const body = await take(size, keep)
      if (keep) files.set(name, body)
      await take((512 - (size % 512)) % 512, false)
    }
  } finally {
    await stream.cancel()
  }
  return files
}
type Tool = {
  FS: {
    writeFile: (name: string, data: string | Uint8Array) => void
    readFile: (name: string) => Uint8Array
  }
  callMain: (args: string[]) => number
}
async function run(
  files: Files,
  name: string,
  args: string[],
  inputs: Record<string, string | Uint8Array>,
  output: string,
) {
  const glue = decode.decode(files.get(name + '.js')).replace(/^#![^\n]*\n/, '')
  const url = URL.createObjectURL(
    new Blob([glue, '\nexport default createModule;'], { type: 'text/javascript' }),
  )
  let log = ''
  const print = (line: string) => {
    if (log.length < 6000) log += line + '\n'
  }
  try {
    const create = (await import(/* @vite-ignore */ url)).default
    const compiled = await WebAssembly.compile(files.get(name + '.wasm')! as BufferSource)
    const tool: Tool = await create({
      noInitialRun: true,
      print,
      printErr: print,
      instantiateWasm(imports: WebAssembly.Imports, ready: (m: WebAssembly.Instance) => void) {
        ready(new WebAssembly.Instance(compiled, imports))
      },
    })
    for (const [path, contents] of Object.entries(inputs)) tool.FS.writeFile(path, contents)
    if (tool.callMain([...args, '-o', output]) !== 0) throw Error(log || name + ' failed')
    return tool.FS.readFile(output)
  } catch (error) {
    throw Error(name + ': ' + (log || String(error)))
  } finally {
    URL.revokeObjectURL(url)
  }
}

self.onmessage = async ({ data }: { data: { archive: File; source: string } }) => {
  try {
    if (data.source.length > 32768) throw Error('Source exceeds 32 KiB.')
    const files = await unpack(data.archive)
    const isa = ['-march=rv32i', '-mabi=ilp32', '-mno-relax']
    const asm = await run(
      files,
      'cc1',
      [...isa, '-quiet', '-O1', '-ffreestanding', '-msmall-data-limit=0', '-I/', '/main.c'],
      { '/stdint.h': header, '/main.c': data.source },
      '/main.s',
    )
    const obj = await run(
      files,
      'riscv-as',
      [...isa, '/input.s'],
      { '/input.s': decode.decode(asm) + '\n' + startup },
      '/main.o',
    )
    const elf = await run(
      files,
      'riscv-ld',
      ['-m', 'elf32lriscv', '--no-relax', '-T', '/link.ld', '/main.o'],
      { '/link.ld': linker, '/main.o': obj },
      '/program.elf',
    )
    self.postMessage({ elf }, { transfer: [elf.buffer] })
  } catch (error) {
    self.postMessage({ error: String(error) })
  }
}
