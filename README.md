# PixelTrace

A RISC-V debugger that lets you click a pixel and step back to the instruction that drew it.

![The harbor running with a 127-byte stride. Two stores to pixel (63, 64) point to the same line in harbor.c.](docs/images/debugger.png)

[Watch the offline walkthrough](docs/media/PixelTrace.mp4) · [Run the same steps in Turkish](docs/demo.tr.md)

## Run locally

The frontend uses Node.js 24 and npm.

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

Choose **Jump to write** on the second row, then press **Back**. The pixel turns light blue again. The PC returns to `0x1058`, ready to repeat the store.

To straighten the lighthouse, choose **Find stride read** → **Before load**. In RAM, change `127` to `128` and click **Fork & run**.

![The same ELF before and after changing stride in RAM](docs/images/comparison.png)

Try the same edit one instruction later. Click **Inspect** on the original frame, choose **Find stride read** and open **RAM** directly. Change the value to 128 and fork again. Both runs draw the same crooked lighthouse. By the time you edit RAM, the loop already has its copy of `stride` in register `a0`.

## Follow the writes

**Write heatmap** groups pixels by the number of CPU stores up to the selected event. On the original frame, 95 pixels are untouched, 12,098 have one write, and 95 have two. Try **Back** on the second store. The heatmap and the history both lose a write even if the two stores have the same value. RAM patches never add a store.

Open **Registers** to see the previous and new value for the selected instruction. After **Back**, the arrow shows what was restored. A patch that changes an instruction removes its C location until the original bytes return. Recorded stores keep the instruction they executed.

**Patch before vs after** runs two temporary copies of the original harbor trace. Both finish with 128 in RAM. Only the early edit changes the loaded value. It changes 9,210 pixels and reproduces every byte of [harbor.bin](programs/harbor.bin). The late edit changes zero pixels. **Pixel diff** compares the two final frames, independently of write counts.

## Stepping back

The [Rust interpreter](core/cpu.rs) runs in a [Web Worker](src/worker.ts). It loads the ELF into 128 KiB of RAM and uses the same [RV32I decoder](core/isa.rs) for execution and disassembly. A DWARF line table connects the highlighted PC to the C source.

Each step saves the previous PC, stop state and any register or memory changes. **Back** restores those values. Dragging the timeline over a longer distance uses [checkpoints and replay](core/trace.rs). A RAM edit creates a branch with its own history.

In `repeat.elf`, both stores write 255 to pixel (42, 17). Jump to the second write and press **Back**. The pixel stays white, but the write count drops from two to one.

## Try another program

**Open → Open ELF** accepts local little-endian RISC-V ELF32 executables up to 2 MiB. Load segments must fit in 128 KiB. Keep the symbol table, an aligned executable entry section of at most 16 KiB, and a writable `framebuffer` symbol of exactly 128 × 96 bytes. Each byte indexes the bundled palette. The reset PC comes from the ELF entry. Programs must initialize their own stack.

Try [tiles.elf](programs/tiles.elf) with or without [tiles.json](programs/tiles.json). A missing or mismatched source map leaves the assembly usable. The optional `stride` symbol enables read navigation and `harbor` enables source coordinates. Only the bundled harbor program offers the guided timing experiment. Validation happens in the worker. Invalid files leave the previous session intact. A successful load replaces it.

### Compile C locally

- **Browser.** Download [riscv-wasm-toolchain.tar.gz](https://raw.githubusercontent.com/NoNamedCat/riscv-wasm-toolchain/main/riscv-wasm-toolchain.tar.gz) once from [NoNamedCat's GCC and Binutils build](https://github.com/NoNamedCat/riscv-wasm-toolchain). In **Open → C editor**, select the archive, edit [tiles.c](firmware/tiles.c), then choose **Compile C** and **Run ELF** or **Save ELF**. The optional archive stays separate from the HTML. The worker checks its [SHA-256](docs/architecture.md#optional-browser-compiler), then runs entirely on the device. It supplies the startup assembly, a minimal `stdint.h` and a linker script. Browser builds have symbols but no C line map.
- **Native.** With [Clang, LLD and pyelftools](docs/architecture.md#rebuilding-the-binaries) installed, run `npm run examples -- --source firmware/tiles.c` from the repository root. Substitute your own source path to produce `programs/local.elf` and `programs/local.json`. Load these together for C and assembly.

### Compare several experiments

Each **Fork & run** copies the current prefix into a new branch. Open **Branches** by the timeline to rename or remove experiments, inspect parent events, RAM edits and trace buffer costs, or choose two runs for **Compare pair**. The branch selector restores each cursor. **Inspect** opens the chosen frame at its final recorded event. The original branch cannot be renamed or deleted. All branches live in memory until you load a new program or reload the page.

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

The static build uses the `/pixeltrace/` base path. Run `npm run test:pages` to serve it on loopback and verify the worker. The [manual workflow](.github/workflows/pages.yml) requires GitHub Pages configured for Actions. Building locally does not deploy anything.

To record the walkthrough, run `npm run demo` after building. Playwright captures a real offline session. Install the Playwright Chromium and FFmpeg dependencies first. Set `FFMPEG` to the path to an H.264-capable FFmpeg executable or put it on PATH. Without an encoder the script saves WebM.

[Architecture and benchmarks](docs/architecture.md) · [Rebuilding the binaries](docs/architecture.md#rebuilding-the-binaries) · [Türkçe teknik notlar](docs/learn.tr.md) · [Demo](docs/demo.tr.md) · [V2 test report in Turkish](docs/validation.tr.md)
