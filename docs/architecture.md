# PixelTrace internals

The browser loads two binaries. One is the debugger, a [Rust library](../core/bridge.rs) compiled to WebAssembly. The other is a RISC-V program compiled from C. The debugger interprets the RISC-V instructions in a [worker](../src/worker.ts). React gets a snapshot of the machine and a copy of the 12,288 framebuffer bytes.

## From C to a pixel

[harbor.py](../scripts/harbor.py) generates a C array, a 256-color RGB palette and a raw copy of the raster. Only the tests read [the raw copy](../programs/harbor.bin). The browser gets the source pixels from the ELF and draws from the emulated framebuffer.

[Startup](../firmware/start.S) sets the stack pointer, calls `main` and executes EBREAK on return. [harbor.c](../firmware/harbor.c) reads the aligned volatile `stride` once. It rejects values outside 1–128, so the largest offset the loop can write is `95 × 128 + 127 = 12,287`.

### Memory layout of `harbor.elf`

| Symbol or region | Address | Size |
| --- | --- | ---: |
| `_start` and code | `0x1000` | 120 B |
| `harbor` | `0x1078` | 12,288 B |
| `stride` | `0x8000` | 4 B |
| `framebuffer` | `0x10000`–`0x12FFF` | 12,288 B |
| Initial stack pointer | `0x20000` | One byte past RAM |

[The ELF loader](../core/elf.rs) checks the format, table bounds, alignment, segment extents, overlap and entry point before execution. Each `PT_LOAD` segment contributes `p_filesz` bytes at `p_vaddr`. The loader zeroes the rest up to `p_memsz`, so the framebuffer starts blank without any CPU stores.

The loader finds the symbols in the ELF symbol table and checks their extents against the sections and segments. Only `framebuffer` is required. [repeat.c](../firmware/repeat.c) has no image array or stride variable.

### Reading the two source columns

The C line and the image coordinates in **Write history** come from different places.

- **C line.** [build_examples.py](../scripts/build_examples.py) reads the [DWARF 4 line program, section 6.2](https://dwarfstd.org/doc/DWARF4.pdf) with pyelftools. Each row covers the range from its address up to the next address. `end_sequence` closes the range. The script skips line zero and empty ranges. Rust checks the ELF SHA-256, address ranges and line numbers. If the map is missing or stale, the debugger shows assembly alone.
- **Image coordinates.** The harbor loop reads one source byte before each store. If the preceding data access was a read inside `harbor`, the debugger converts its offset to an (x, y) pair. This is specific to that loop. The debugger does not infer data dependencies across arbitrary instructions.

Each loaded executable keeps an immutable image of its text section and an indexed lookup of source lines. A live PC resolves to C only when the word in RAM still matches the image. A historical store or read is checked against the word recorded at execution. RAM edits can therefore invalidate one instruction without changing the history of a previous store at the same address. Restoring the original bytes restores the location.

The yellow row shows the instruction selected for inspection. The footer shows the live PC. After **Jump to write**, the machine has already executed the selected store, so its PC is usually four bytes ahead.

## Instruction support

[isa.rs](../core/isa.rs) decodes each instruction for both the [interpreter](../core/cpu.rs) and the assembly listing. The table covers the 40 instructions in the [RV32I base integer ISA](https://docs.riscv.org/reference/isa/v20260120/unpriv/rv32.html).

| Family | Instructions | Execution details |
| --- | --- | --- |
| Upper immediate | LUI, AUIPC | Shift the immediate left by 12. AUIPC adds the old PC. |
| Jump | JAL, JALR | Save PC + 4. JALR clears target bit 0 before checking alignment. |
| Branch | BEQ, BNE, BLT, BGE, BLTU, BGEU | Check target alignment only for taken branches. |
| Load | LB, LH, LW, LBU, LHU | Little-endian reads. LB and LH sign-extend. A load into x0 can still fault. |
| Store | SB, SH, SW | Write the low 8, 16 or 32 bits after validating the whole access. |
| Immediate ALU | ADDI, SLTI, SLTIU, XORI, ORI, ANDI, SLLI, SRLI, SRAI | Sign-extend 12-bit operands. Shifts use five bits. |
| Register ALU | ADD, SUB, SLL, SLT, SLTU, XOR, SRL, SRA, OR, AND | Arithmetic wraps at 32 bits. Shifts use the low five bits. |
| Ordering | FENCE | Advance the PC. Memory accesses already complete in order on this single core. |
| Environment | ECALL, EBREAK | Halt with distinct stop reasons and retain the PC. |

The core requires naturally aligned data and four-byte instruction alignment. A failed instruction leaves registers and RAM unchanged. A jump to an aligned address outside RAM succeeds, then the next fetch faults. **Back** also works on a fault.

RAM is flat. There is no MMU, operating system, privileged execution, device timing or support for M, A, C, F, Zicsr or Zifencei.

## Rewinding a write

[Trace](../core/trace.rs) numbers events from one. At cursor zero the ELF is loaded and no instruction has run. Each event records a CPU step, a stop or a RAM patch.

In the bundled program the index for framebuffer byte `0x1203F` contains `[41935, 41945]`. Move the cursor to 41944 and a binary search returns only the first entry. The next step can reuse the recorded event without appending the same ID a second time.

A delta stores the old PC, instruction word, previous stop and any overwritten register value. A data access records its direction, address, width and the old and new bytes. Each store enters the index of every framebuffer byte it covers, even if the value stays the same. ELF loading and debugger edits never count as CPU writes.

| Operation | Work performed |
| --- | --- |
| Back | Restore one delta and decrement the cursor. No RAM copy. |
| Seek | Undo up to 64 nearby events directly. For longer jumps use the closest preceding checkpoint or the current machine if closer. Checkpoints are 4,096 events apart, so replay takes at most 4,095 steps. |
| Fork & run | Copy the visible trace, checkpoints and pixel indexes. Record the edit as a reversible event and continue in the experiment. |

Each branch has a 250,000-event limit. The [branch manager](../src/Branches.ts) protects the root, keeps up to three additional engines and limits the sum of their stored event counts, including copied prefixes, to 500,000. Replay uses existing slots. Each child owns its own machine, deltas, indexes and checkpoints. Engines share immutable ELF metadata through Rust reference counting. Deletion frees the WASM handle immediately and switches an active selection to its surviving parent or the root. Linear memory can stay allocated for reuse. The displayed byte count includes the machine and vector capacities, excluding shared metadata, allocator bookkeeping and browser objects. The initial run uses batches of 4,096 events and displays the frame at EBREAK. Interactive runs use batches of 768, yielding between them for pause requests.

EBREAK halts instruction execution. When the next recorded event is a debugger edit, the run result stays pending until that edit has been replayed within the event budget. The CPU stays halted throughout. This also works when the halt is exactly the last event of a batch. A debugger write bypasses CPU watchpoints and write indexes.

The heatmap returns one byte per pixel from the Rust indexes, capped at two. The counts come from the full histories at the cursor. The browser pages individual write records in groups of 128. The [bridge](../core/bridge.rs) reports a register delta only when a register other than x0 changes value. Before moving the cursor back, the worker saves the delta of the event being undone. A store has no register delta, even if the preceding instruction changed a register. Both register views use the same selection.

Each comparison reads the final frame and the ordered patch list from the same engine, then restores its cursor. A fork inherits only the edits up to its fork point. Two siblings can have the same patch event number and different values.

The timing control saves the original cursor, forks once before the stride read and once after it, releases each temporary engine after obtaining its result and restores the original cursor even on failure. These trials leave user branches untouched.

Click the gutter to break before an instruction. **Watchpoint** stops after a CPU store touches the selected byte. **Find stride read** searches the recorded accesses for the first read covering the ELF symbol. **Before load** moves back one event. The debugger supports one breakpoint and one watchpoint at a time.

## Local ELF input

Files are read by the CPU worker. A new engine must load successfully before replacing the session. ELF size is capped at 2 MiB, the entry text section at 16 KiB, and the optional JSON map at 128 KiB. Limits of 128 program headers, 512 section headers, 16,384 symbol entries and 4,096 map rows bound table processing. An empty GNU ld load segment maps no bytes. Nonempty segments still have to pass range and alignment checks. A wrong map hash leaves the instruction listing available. The `stride` controls are available independently of source lines.

## Optional browser compiler

The [compiler worker](../src/compiler.ts) accepts the [GCC/Binutils archive](https://github.com/NoNamedCat/riscv-wasm-toolchain) with SHA-256 `65c815904b29c7ac3fe942ecd1716748895f660b0087277857a21376e8acb5c7`. The tested archive is 64,374,131 bytes. Other versions are rejected before loading any JavaScript. A streaming gzip reader retains only the Emscripten glue and WASM modules for cc1, GNU as and GNU ld. Every run uses a new worker with a 45-second timeout and a 32,768-character editor limit. Closing the dialog or cancelling compilation terminates the worker.

The editor supplies the same freestanding startup file and linker script as the native build. GCC targets `rv32i` and `ilp32` without relaxation. External headers, libc and runtime helper libraries are unavailable. The ELF is passed through the standard loader. [The compiler test](../scripts/check-compiler.mjs) runs offline, compiles an independent C loop, checks the ELF header, executes the download in a second WASM engine and checks the emitted pixels. It also exercises invalid C and rejects HTTP requests.

## Native measurement

`npm run bench` on 15 December 2026. AMD Ryzen 7 7435HS, Windows x64 build 26300.9974, Rust 1.100.1 (MSVC, release with LTO), Clang 22.1.5.

| Original run | Result |
| --- | ---: |
| Completed instructions | 61,937 |
| Events including EBREAK | 61,938 |
| Logical trace size | 5,416,928 bytes |
| Full rewind using Back, median of 101 runs | 99.3 µs |
| Random seek, median of 1,001 targets | 24.3 µs |

[The benchmark](../examples/measure.rs) times the native core with `Instant`. It excludes the return to the end between trials, worker messages and rendering. Trace size includes the initialized deltas, 16 checkpoints with their RAM buffers, the pixel list headers and their event IDs. It excludes spare capacity, allocator overhead, the live machine, other branches and UI memory.

## Rebuilding the binaries

For Rust changes, match the CLI version to `Cargo.toml`.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.114 --locked
npm run wasm
```

For firmware changes, use Python 3.10+, Clang with RISC-V support and LLD. Set `CLANG` and `LD_LLD` if the tools are outside PATH.

```sh
python -m pip install -r scripts/requirements.txt
npm run examples
llvm-objdump -d -S -M no-aliases programs/harbor.elf
```

[The build script](../scripts/build_examples.py) targets `riscv32-unknown-elf` with `-march=rv32i -mabi=ilp32 -ffreestanding -nostdlib -g -gdwarf-4 -O1`. It disables loop unrolling, linker relaxation and small-data addressing. [link.ld](../firmware/link.ld) fixes the segment addresses. Changing the compiler may move individual instructions and alter the event numbers.

If you already have the optional Windows tool cache in `.tools`, run `. .\scripts\local-tools.ps1` in PowerShell from the project root.

## Checking a build

Run `npm ci` once and install Chromium with `npx playwright install chromium` if needed. The [CI workflow](../.github/workflows/test.yml) checks the bundled files and a source rebuild.

```sh
cargo fmt --check
cargo clippy --locked --all-targets -- -D warnings
npm run verify
npm run test:dev
```

`npm run verify` runs the Rust suite, type-checks the frontend, builds [the portable HTML](../scripts/portable.mjs) and runs [Playwright](../tests/debugger.spec.ts) offline. The tests compare the original canvas against a separate WASM execution and the patched canvas against the raw raster, hashing all RGBA bytes. `npm run test:dev` checks the worker through Vite on loopback.

## Recording the demo

Run `npm run demo` after `npm run build`. Playwright records the offline HTML. Install the browser and recording tools with `npx playwright install chromium`. Set `FFMPEG` to an H.264-capable FFmpeg executable or put it on PATH. The script saves WebM when FFmpeg is unavailable.
