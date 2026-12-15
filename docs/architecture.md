# PixelTrace engineering notes

## Two build paths meet in the browser

```text
harbor.py ──> harbor.inc ─┐
                          ├─ Clang + LLD ─> ELF ─> DWARF 4 line rows + SHA-256
start.S + link.ld + C ────┘                   │             │
                                             └──────┬──────┘
Rust core ──> wasm32-unknown-unknown ──> wasm-bindgen│
                                          │        │
                                          ▼        ▼
                                      Worker / Engine
                                          │
                              CPU state + indexed RAM bytes
                                          │
                       React inspectors + Canvas + local palette
```

The shipped browser entry point uses the actual ELF bytes, line JSON and indexed palette. The original raster `programs/harbor.bin` is a test oracle. The UI never imports it. The [portable build](../scripts/portable.mjs) embeds the Vite entries and local notices into `dist/PixelTrace.html`. Playwright opens this file with the browser context offline.

### Firmware

[The generator](../scripts/harbor.py) draws on a 128 × 96 integer grid with a seeded random number generator and a fixed table of 256 distinct RGB values. It emits the C initializer, raw raster and palette. The C code reads an aligned volatile word into `pitch` exactly once. It rejects values outside 1–128 before the first store. The maximum destination offset is `95 × 128 + 127 = 12,287`. BSS supplies initial zeros without a clear loop. The second program writes one byte twice independently of the harbor.

The [build script](../scripts/build_examples.py) compiles for `riscv32-unknown-elf` with `-march=rv32i -mabi=ilp32 -ffreestanding -nostdlib -g -gdwarf-4 -O1 -mno-relax -msmall-data-limit=0 -fno-unroll-loops`. LLD links directly through [link.ld](../firmware/link.ld) with relaxation disabled. The compiler's target integer definitions supply a [minimal freestanding header](../firmware/stdint.h). [Startup](../firmware/start.S) establishes the stack, calls `main` and stops with EBREAK.

### Loading and source locations

[elf.rs](../core/elf.rs) accepts ELF32 little-endian RISC-V executables. It checks header widths, table spans, file lengths, checked address sums, alignment, segment overlap, RAM extents and executable entry placement. For each `PT_LOAD` it copies `p_filesz` bytes at `p_vaddr` and zeros the remainder up to `p_memsz`. The loader reads the executable section containing the entry and the symbol/string tables, including each relevant symbol's size and section extent. It requires a writable `framebuffer`. The `stride` and `harbor` symbols are optional. The runtime models flat RAM, without an MMU or hardware page protection.

| Region in the shipped harbor ELF | Address | Size |
| --- | --- | ---: |
| Entry and instructions | `0x1000` | 120 B |
| Constant raster | `0x1078` | 12,288 B |
| Volatile stride | `0x8000` | 4 B |
| Framebuffer | `0x10000`–`0x12FFF` | 12,288 B |
| Initial SP, one past the top of RAM | `0x20000` | Stack grows down |

The Python build walks each compilation unit's line program using pyelftools. It closes a row at the next address, resets on `end_sequence` and skips line zero and empty ranges. The resulting intervals are half-open. This follows the [DWARF 4 line number program, section 6.2](https://dwarfstd.org/doc/DWARF4.pdf). Only rows for the displayed C file are retained. Rust verifies the ELF SHA-256, row extents and source line bounds. A missing or mismatched map leaves the assembly view available. Some optimized instructions and startup code have no C location. The hash identifies the binary version associated with the map.

## Instruction support

The base ISA follows the [RV32I integer instruction definitions](https://docs.riscv.org/reference/isa/v20260120/unpriv/rv32.html). [isa.rs](../core/isa.rs) reconstructs I, S, B, U and J immediates and validates opcode fields. The same decoded operation drives the assembly text and the [interpreter](../core/cpu.rs).

| Family | Implemented operations | Behavior |
| --- | --- | --- |
| Upper immediate | LUI, AUIPC | High 20 bits, or PC plus the shifted immediate |
| Jump | JAL, JALR | Link is old PC + 4. JALR clears target bit 0 before the alignment check. |
| Branch | BEQ, BNE, BLT, BGE, BLTU, BGEU | Signed and unsigned comparisons, target checked only if taken |
| Load | LB, LH, LW, LBU, LHU | Little-endian 1/2/4-byte reads. LB and LH sign-extend. Loads into x0 can still fault. |
| Store | SB, SH, SW | Low 8/16/32 bits, validated before mutation |
| Immediate ALU | ADDI, SLTI, SLTIU, XORI, ORI, ANDI, SLLI, SRLI, SRAI | Signed 12-bit immediates for ordinary operands, five-bit shift amounts |
| Register ALU | ADD, SUB, SLL, SLT, SLTU, XOR, SRL, SRA, OR, AND | Wrapping arithmetic, low five shift bits, arithmetic and logical right shifts |
| Ordering | FENCE | Advances PC. The single synchronous core has no pending stores or independent device queues. |
| Environment | ECALL, EBREAK | Record distinct reversible stops with the offending PC retained |

The 40 base operations are implemented. The model excludes M, A, C, F, Zicsr, Zifencei, traps into guest software, privileged modes and OS facilities. Fetch and taken control transfers require four-byte alignment. Halfwords and words require natural alignment. An illegal word, bad alignment or out-of-RAM access records a stop, leaves the failed instruction's register and memory effects uncommitted and can be undone. A valid aligned jump outside RAM faults on the following fetch.

## Time, memory and branches

A branch has an append-only event array, a cursor, a live machine, checkpoints and one sorted event ID list per framebuffer byte. Event IDs start at one and are scoped to a branch. Cursor zero means the loaded, unexecuted machine. An event is a CPU step, including a stop attempt, or a timestamped debugger patch.

- A delta records the old PC, instruction word, old stop, optional destination register and old value, and an optional memory access. The access contains direction, address, width and old/new bytes packed into 32-bit words. Fetch is separate from data access. An unchanged CPU store is still an event.
- On append, the event ID goes into every covered pixel list. The address, width and event ID determine the affected history entries. Loading the ELF and user patches never enter these lists. Frame metrics count byte hits. A four-byte store to four pixels contributes one hit to each.
- History queries use a binary search for the prefix ending at the cursor. Back restores the saved bytes, register, PC and stop, then exposes the earlier history prefix. It takes constant work per instruction. The recorded future stays available.
- [Trace::seek](../core/trace.rs) directly undoes up to 64 nearby backward events. For long jumps it restores a checkpoint at a multiple of 4,096, or reuses a closer forward starting state. It re-executes at most 4,095 events with no new index entries. Debug builds check each replayed delta against its original. Patches replay in the same order as CPU events.
- A fork copies the prefix, its checkpoints and visible pixel lists, then appends one RAM patch and executes forward. A fork therefore costs space proportional to the copied prefix. There is one immutable original execution and one replaceable experiment. Their cursors can move independently. Reloading the page discards both.
- At 250,000 events the trace stops explicitly. The limit counts patches and terminal events. One instruction breakpoint stops **before** fetch. One byte watchpoint stops **after** a CPU store overlapping the watched address. RAM patches never trigger it.

The worker starts with batches of 4,096 events, then uses interactive batches of 768 with yields so pause messages can run. The worker sends snapshots at batch boundaries. The CPU remains deterministic regardless of the browser's timer resolution. The initial run reaches EBREAK before the first visible frame.

### Which instruction is highlighted?

Selecting a pixel focuses the latest visible store. **Jump to write** applies events through that exact store. The yellow row names the executed instruction and the footer shows the machine's next PC. Dismiss the focus tag to view the current PC. **Find stride read** finds the first recorded data read covering the address of `stride` and moves immediately after it. **Before load** seeks to the preceding event. These operations deliberately answer different questions.

The source coordinate on each history row is the preceding data read when it falls inside the ELF's `harbor` array. The shipped loop performs one source load per store. This association describes that loop and does not perform general data-flow or root-cause analysis. The C location comes independently from the PC table.

### Native measurement

One run of `npm run bench` on 15 December 2026 used an AMD Ryzen 7 7435HS, Windows x64 build 26300.9974, Rust 1.100.1 x86_64-pc-windows-msvc, release profile with LTO, and the included ELF built by Clang 22.1.5. [The benchmark](../examples/measure.rs) uses `Instant` and consumes the restored machine via `black_box`.

| Quantity | Measurement |
| --- | ---: |
| Executed steps including the terminal EBREAK | 61,938 |
| Completed instructions before the stop | 61,937 |
| Logical trace storage for the original run | 5,416,928 bytes |
| Full undo by 61,938 successive Back operations, median of 101 | 119,900 ns |
| Random seek, median of 1,001 deterministic targets | 26,500 ns |

The trace size sums initialized deltas, 16 checkpoint structures and RAM buffers, the pixel list headers and their initialized event IDs. The live machine, unused vector capacity, allocator overhead, ELF, UI and second branch are excluded. Full undo timing excludes the return to the end between trials. These numbers measure the native core. Browser rendering and Worker transport have separate costs.

## Verification

`cargo test --locked` exercises instruction families, traps, BSS, bad ELF spans, stale maps, sequential byte reads, undo, random seek equivalence, prefix visibility, patch timing, the trace cap and repeated and wide stores. [The Playwright suite](../tests/debugger.spec.ts) initializes another copy of the shipped WASM in Node, expands its frame through the palette and compares every RGBA byte with the offline canvas via SHA-256. It checks the corrected canvas against the raw source raster. Additional cases cover the late patch, breakpoint, watchpoint, pause, high-DPI resize, guide and second program.
