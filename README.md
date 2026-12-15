# PixelTrace

A RISC-V debugger that lets you click a pixel and step back to the instruction that drew it.

![The harbor running with a 127-byte stride. Two stores to pixel (63, 64) point to the same line in harbor.c.](docs/images/debugger.png)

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

## Stepping back

The [Rust interpreter](core/cpu.rs) runs in a [Web Worker](src/worker.ts). It loads the ELF into 128 KiB of RAM and uses the same [RV32I decoder](core/isa.rs) for execution and disassembly. A DWARF line table connects the highlighted PC to the C source.

Each step saves the previous PC, stop state and any register or memory changes. **Back** restores those values. Dragging the timeline over a longer distance uses [checkpoints and replay](core/trace.rs). A RAM edit creates a branch with its own history.

In `repeat.elf`, both stores write 255 to pixel (42, 17). Jump to the second write and press **Back**. The pixel stays white, but the write count drops from two to one.

## Tests and limits

```sh
cargo test --locked        # Rust core
npm run check              # TypeScript
npm run build && npm test  # Offline Playwright tests
```

Install Chromium once with `npx playwright install chromium` if needed. On Windows the tests also support a standard Chrome installation. `npm run verify` runs all three checks.

PixelTrace runs the two bundled programs on one RV32I core. It stops on ECALL, EBREAK, invalid instructions and misaligned or out-of-bounds accesses. The session holds one original run and one experiment, each limited to 250,000 events.

[Architecture and benchmarks](docs/architecture.md) · [Rebuilding the binaries](docs/architecture.md#rebuilding-the-binaries) · [Türkçe teknik notlar](docs/learn.tr.md) · [Demo](docs/demo.tr.md)
