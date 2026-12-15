# Debugging the harbor demo

[Watch the recording](media/PixelTrace.mp4) · [Follow the instructions and memory addresses](learn.md)

Start PixelTrace with `npm run dev`, or run `npm run build` and open `dist/PixelTrace.html` offline. The debugger runs `harbor.elf` until it reaches `EBREAK`. The lighthouse leans to the right.

## Trace two writes to one pixel

Select pixel **(63, 64)**. [Write history](images/debugger.png) shows two executions of the same `sb` instruction. The first writes palette index 243 and the second writes 241. Select the second entry to see the corresponding lines in the [C and assembly panels](images/history.png).

Press **Back**. The pixel turns light blue again. All 32 registers keep their values because the store only changed memory. Press **Step** to replay the store.

## Fix the row stride

Choose **Find stride read** and then **Before load**. The next instruction will read the row stride from RAM. In the [RAM panel](images/ram.png), change **Value** from `127` to `128` and choose **Fork & run**.

In the [comparison view](images/comparison.png), the lighthouse on the right stands upright. Each frame lists its own RAM patches underneath. Turn on **Pixel diff** to highlight the 9,210 pixels that changed color.

Return to **Debugger** and choose **Patch before vs after**. With the late patch, RAM holds 128 but the lighthouse still leans. The CPU had already loaded 127 into register `a0`.

## Load another program

Choose **Open → Open ELF** and select [tiles.elf](../programs/tiles.elf). Add [tiles.json](../programs/tiles.json) to follow the C source as you step through the program. Loading a new program clears the current branches.

See [Compile C locally](../README.md#compile-c-locally) to try your own program.
