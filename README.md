# PixelTrace

Trace a broken pixel to the RISC-V store that wrote it, rewind to a C variable read, and try a RAM patch in a separate execution.

![PixelTrace running harbor.elf with pixel (63, 64) selected, two byte stores and the matching C and RV32I instructions](docs/images/debugger.png)

## Run it

With Node.js 24 and npm, run these commands in the repository root.

```sh
npm ci
npm run dev
```

Open the local URL printed by Vite. For a single offline file, run `npm run build` and open **`dist/PixelTrace.html`** directly in a modern browser. The file includes the Web Worker, WebAssembly module, firmware, source maps, palette and fonts. There are no remote services or keys.

The [ELF files and maps](programs/) and [compiled Rust module](src/wasm/) are included. The browser can run both programs without a C compiler or Rust installation.

## One pixel, two writes

1. Click **Guided demo** and select the crosshair at **(63, 64)**. The display reads 128 bytes per row. This program advances 127.
2. Inspect both rows under **Write history**. Click **Jump to write** on the second row. The highlighted instruction wrote that byte. The status bar shows the PC of the machine *after* the event.
3. Click **Find stride read**. It looks up the ELF symbol and finds a recorded load. This is a separate investigation from finding the last store.
4. Click **Before load**. Change **Value** from `127` to `128` in RAM and click **Fork & run**.
5. Compare the frames, toggle **Pixel diff**, then use **Inspect** to return to either branch. Try patching immediately *after* the load as a control. The CPU already has its copy of `pitch` and the frame stays broken.

![Original and patched frames with measured coverage and changed pixel count](docs/images/comparison.png)

| Observed in the bundled example | Original | Patched before load |
| --- | ---: | ---: |
| Framebuffer byte writes | 12,288 | 12,288 |
| Distinct destinations | 12,193 | 12,288 |
| Destinations written twice | 95 | 0 |
| Untouched destinations | 95 | 0 |
| Final palette index at (63, 64) | 241 | 228 |

**9,210 pixels change color.** The 95 overlaps count destinations written twice within one run. The color comparison checks the final bytes of two frames. The corrected frame also matches every byte of [the independent source raster](programs/harbor.bin).

## Debugger controls

| Action | Control |
| --- | --- |
| Run or pause | Space. Run from a halt replays the branch from its beginning. |
| Advance or undo one event | Right or left arrow. A focused canvas uses arrow keys to move the selection. |
| Reset the cursor | R. The recorded future and branch patches remain available. |
| Seek | Drag the timeline, use its end buttons or enter an event number. |
| Break before an instruction | Click the gutter to the left of its assembly address. |
| Stop after writing a byte | Select the pixel and toggle Watchpoint. |
| Inspect machine state | G opens registers. M opens RAM. Choose an address and press Go, or select a byte. |
| Inspect a repeated write | Choose `repeat.elf`. Its two volatile stores both write 255 to (42, 17). |

Changing programs starts a fresh session. The debugger holds the original and one experiment in memory. A new fork replaces the experiment. On narrow screens use the **Framebuffer** and **Code & RAM** tabs.

## How it works

- [The firmware](firmware/harbor.c) reads a volatile global once, validates it and copies one indexed byte per pixel. A [seeded drawing script](scripts/harbor.py) generates the original night harbor, C array and 256-color palette.
- [The loader](core/elf.rs) validates ELF32, loads `PT_LOAD` segments, clears BSS, resolves symbols and checks the ELF digest against [DWARF line ranges](scripts/build_examples.py).
- [The Rust interpreter](core/cpu.rs) fetches each word from RAM. Execution and disassembly share [one RV32I decoder](core/isa.rs). The CPU has 32 integer registers, a PC and 128 KiB of little-endian RAM.
- [The trace](core/trace.rs) records register and memory deltas, indexes stores by byte and checkpoints every 4,096 events. [The worker](src/worker.ts) runs the Rust module via wasm-bindgen in batches. [Canvas](src/Screen.tsx) maps framebuffer bytes to palette colors.

### Undoing one store

In the shipped ELF, event `#41,945` executes `sb a7, 0(a6)` at `0x1058`. It replaces palette index 243 with 241 at `0x1203F`. **Back** restores 243, the original PC and stop state, then moves the history cursor before that event. Only the first store is visible. **Step** re-executes the instruction without duplicating its index entry. A long seek restores a checkpoint and replays the remaining events.

### Scope

The interpreter implements the 40 base RV32I instructions with strict alignment. It models a single in-order core. ECALL and EBREAK halt execution. M, A, C, F, privileged modes, system calls, peripherals and cycle timing are outside its scope. The UI runs the two bundled, symbol-bearing programs. Each branch can hold 250,000 events. See the [instruction table, memory layout, measurement method and limits](docs/architecture.md).

## Verify and rebuild

Run `npm ci` first. Use current stable Rust for the native tests. For the Playwright tests, install Chromium with `npx playwright install chromium`. On Windows the tests use the standard Chrome installation when available.

| Command | What it checks |
| --- | --- |
| `cargo test --locked` | ISA, loader, full undo, replay, random seeks, pixel histories and patch timing |
| `cargo fmt --check` and `cargo clippy --locked --all-targets -- -D warnings` | Rust formatting and linting |
| `npm run check` | TypeScript, including the worker and browser tests |
| `npm run build` | Type-check, bundle and produce the portable HTML |
| `npm test` | Open the built file offline, check every canvas pixel and exercise the debugger |
| `npm run verify` | Native tests, production build and Playwright in sequence |
| `npm run test:dev` | Launch Vite on loopback and smoke-test the development worker |
| `npm run bench` | Measure the native trace, full undo and random seeks |

To rebuild the Rust browser module after editing the core, install the matching CLI and target.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.114 --locked
npm run wasm
npm run verify
```

To regenerate the firmware, use Python 3.10+, Clang with RISC-V support and LLD. Run the following in a Python environment where `python` resolves to that interpreter. Set `CLANG` and `LD_LLD` if needed.

```sh
python -m pip install -r scripts/requirements.txt
npm run examples
llvm-objdump -d -S -M no-aliases programs/harbor.elf
npm run verify
```

The [CI workflow](.github/workflows/test.yml) checks both the bundled artifacts and a full source rebuild. Compiler versions can change instruction addresses and counts. The tests derive event IDs from execution.

On a Windows workstation with an existing project-local toolchain under `.tools`, run `. .\scripts\local-tools.ps1` from the repository root to activate it for that PowerShell session. The optional cache is excluded from source control. Fresh checkouts use the standard installation steps above.

## Project notes

- [Architecture, RV32I support and measured trace costs](docs/architecture.md)
- [Teknik mülakat ve öğrenme notları](docs/learn.tr.md)
- [40 saniyelik demo akışı ve ekran görüntüleri](docs/demo.tr.md)
- [Türkçe LinkedIn taslağı](docs/linkedin.tr.md)
