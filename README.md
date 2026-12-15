# PixelTrace

PixelTrace is a browser debugger for RV32I programs. Click a pixel to find every instruction that wrote to it, then step back through the program one instruction at a time.

![The harbor running with a 127-byte stride. Two stores to pixel (63, 64) point to the same line in harbor.c.](docs/images/debugger.png)

[Video](docs/media/PixelTrace.mp4) · [Demo walkthrough](docs/demo.md) · [Tracing a pixel](docs/learn.md) · [Architecture](docs/architecture.md)

## Run locally

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open the address Vite prints. For an offline copy, run `npm run build` and open `dist/PixelTrace.html` directly. The [firmware binaries](programs/) and [WebAssembly module](src/wasm/) are checked in, so you can skip the toolchains unless you're changing the C or Rust code.

## Why the lighthouse leans

The display reads 128 bytes per row. [The C program](firmware/harbor.c#L11-L20) writes 128 pixels, then advances the row offset by 127 bytes. The first pixel of each new row overwrites the last pixel of the previous one.

Click the crosshair at **(63, 64)**. Both entries in **Write history** point to the same `sb` instruction.

```text
event     PC       instruction    address   palette index    source (x, y)
41935     0x1058   sb a7, 0(a6)   0x1203F     0 → 243        (127, 64)
41945     0x1058   sb a7, 0(a6)   0x1203F   243 → 241        (  0, 65)
```

Choose **Jump to write** on the second row and press **Back**. The pixel turns light blue again. The PC returns to `0x1058`. All 32 registers keep their values because `sb` only wrote to RAM.

To straighten the lighthouse, choose **Find stride read** → **Before load**. In RAM, change `127` to `128` and click **Fork & run**.

![The same ELF before and after changing stride in RAM](docs/images/comparison.png)

Open **Patch before vs after** to see why the timing matters. The early patch changes 9,210 pixels and the frame matches [harbor.bin](programs/harbor.bin) byte for byte. One instruction later, the loop already has 127 in register `a0`. Writing 128 to RAM at that point changes zero pixels.

**Write heatmap** counts stores up to the selected event. In the original frame, 95 pixels have two writes and 95 have none. **Pixel diff** compares the final colors of two frames. You can see the distinction in `repeat.elf`, where both stores write 255 to pixel (42, 17). Undoing the second store changes the count without changing the color.

## Stepping back

The [Rust interpreter](core/cpu.rs) runs in a [Web Worker](src/worker.ts). It loads the ELF into 128 KiB of RAM and uses the same [RV32I decoder](core/isa.rs) for execution and disassembly. A DWARF line table connects the highlighted PC to the C source.

Each step saves the previous PC, stop state and any register or memory changes. **Back** restores those values. Dragging the timeline over a longer distance uses [checkpoints and replay](core/trace.rs). A RAM edit creates a branch with its own history.

**Registers** shows the change made by the selected instruction. **Back** reverses the arrow. If you edit instruction bytes in RAM, the debugger hides the C line for that instruction until its original bytes return.

## Try another program

**Open → Open ELF** accepts local little-endian RISC-V ELF32 executables up to 2 MiB. Load segments must fit in 128 KiB. Keep the symbol table, an aligned executable entry section of at most 16 KiB, and a writable `framebuffer` symbol of exactly 128 × 96 bytes. Each byte indexes the bundled palette. The reset PC comes from the ELF entry. Programs must initialize their own stack.

Try [tiles.elf](programs/tiles.elf) with or without [tiles.json](programs/tiles.json). A missing or mismatched source map leaves the assembly usable. The optional `stride` symbol enables read navigation and `harbor` enables source coordinates. Only the bundled harbor program offers the guided timing experiment. Validation happens in the worker. Invalid files leave the previous session intact. A successful load replaces it.

### Compile C locally

- **Browser.** Download [riscv-wasm-toolchain.tar.gz](https://raw.githubusercontent.com/NoNamedCat/riscv-wasm-toolchain/main/riscv-wasm-toolchain.tar.gz) once from [NoNamedCat's GCC and Binutils build](https://github.com/NoNamedCat/riscv-wasm-toolchain). In **Open → C editor**, select the archive, edit [tiles.c](firmware/tiles.c), then choose **Compile C** and **Run ELF** or **Save ELF**. The optional archive stays separate from the HTML. The worker checks its [SHA-256](docs/architecture.md#optional-browser-compiler), then runs entirely on the device. It supplies the startup assembly, a minimal `stdint.h` and a linker script. Browser builds have symbols but no C line map.
- **Native.** With [Clang, LLD and pyelftools](docs/architecture.md#rebuilding-the-binaries) installed, run `npm run examples -- --source firmware/tiles.c` from the repository root. Substitute your own source path to produce `programs/local.elf` and `programs/local.json`. Load these together for C and assembly.

### Compare several experiments

**Fork & run** copies the trace up to the current event and applies the RAM edit on a new branch. In **Branches**, pick two runs and choose **Compare pair**. Each frame lists its own patches in order, including any inherited from its parent. Expand the list to see the event, address, byte width and values.

Switching branches restores the cursor. **Inspect** opens the selected branch at its last event. The original branch is read-only. Loading another ELF or reloading the page clears the session.

## Tests and limits

```sh
cargo test --locked        # Rust core
npm run check              # TypeScript
npm run build && npm test  # Offline Playwright tests
npm run test:dev           # Vite development server
npm run test:pages         # Static subdirectory
npm run test:compiler -- path/to/riscv-wasm-toolchain.tar.gz  # Optional offline GCC test
```

Install Chromium once with `npx playwright install chromium` if needed. On Windows the tests also support a standard Chrome installation. `npm run verify` runs the Rust suite, builds the app, and runs the offline Playwright suite. The server and compiler tests are separate.

PixelTrace runs one freestanding RV32I core. It stops on ECALL, EBREAK, invalid instructions and misaligned or out-of-bounds accesses. There is no OS, standard library, compressed instruction decoder, hardware multiply or floating point. Each branch has a 250,000-event cap. A session holds up to four branches and 500,000 stored events, including copied prefixes.

The static build runs under `/pixeltrace/`. [Pages deployment](.github/workflows/pages.yml) is manual. For the Rust and C toolchains, see [Rebuilding the binaries](docs/architecture.md#rebuilding-the-binaries).
