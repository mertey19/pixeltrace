# Two writes to the same pixel

In the bundled `harbor.elf`, the CPU writes to pixel (63, 64) twice, ten instructions apart. Both entries in **Write history** have the same program counter (PC).

```text
Event    PC       Instruction     RAM address    Old   New
41935    0x1058   sb a7, 0(a6)    0x1203F          0   243
41945    0x1058   sb a7, 0(a6)    0x1203F        243   241
```

`0x1058` is the address of the store instruction in the loop. `0x1203F` is the address of the byte it writes. The event number identifies which execution of that store to rewind to.

## Where two rows overlap

Each pixel occupies one byte. The display reads 128 bytes per row, from left to right and top to bottom. Coordinates start at zero, so pixel (63, 64) has the following address.

```text
offset  = 64 × 128 + 63 = 8255 = 0x203F
address = 0x10000 + 0x203F = 0x1203F
```

The [C loop](../firmware/harbor.c#L14-L21) reads 128 source bytes per row but adds only 127 to the destination offset `row`. The last pixel of source row 64 and the first pixel of source row 65 land on the same byte.

| Source pixel | Destination offset | Palette index and color |
| --- | --- | --- |
| (127, 64) | 64 × 127 + 127 = 8255 | 243 · Light turquoise `#5FC9EB` |
| (0, 65) | 65 × 127 + 0 = 8255 | 241 · Dark blue `#21458A` |
| (63, 64) after the fix | 64 × 128 + 63 = 8255 | 228 · Blue-violet `#5262A5` |

There are 95 boundaries between the 96 rows. At each boundary the loop writes one byte twice. The 12,288 stores cover 12,193 distinct addresses and leave the last 95 bytes untouched. Correcting the stride changes 9,210 pixels because the offset shifts the rest of each row as well.

## Undoing a store

Choose **Jump to write** on the second entry. Open **Registers** and look at `a6` and `a7`.

```text
0x1058    01180023    sb a7, 0(a6)
                      RAM[a6 + 0] ← a7 & 0xff
```

In `0x01180023`, the `rs1` field selects `x16` (`a6`), and `rs2` selects `x17` (`a7`). Both parts of the S-type immediate are zero, so the address is exactly the value in `a6`. The `funct3` field is also zero, selecting a byte store. Only the low eight bits of `a7` reach memory.

The highlighted line at `0x1058` shows the instruction that just ran. The PC in the footer is already at `0x105C`, the next instruction.

Press **Back** once. The byte in RAM changes from 241 to 243 and the PC returns to `0x1058`. The register panel says **No register change**. Press **Back** again to undo the `addi` that incremented `a4`. Two presses of **Step** replay the increment and the store in order.

## Why the lighthouse can still lean with 128 in RAM

Try the same edit on either side of the load. For each run, set **Value** to `128` and choose **Fork & run**. Between runs, click **Inspect** on the **Original** frame to return to the unmodified trace.

| When to patch | Controls | Result |
| --- | --- | --- |
| After the load | **Find stride read → RAM** | No pixels change. |
| Before the load | **Find stride read → Before load** | All 12,288 pixels match the source image. |

Three instructions explain the difference.

```text
0x1014    lui  a0, 0x8       a0 = 0x8000
0x1018    lw   a0, 0(a0)     a0 = 32-bit word read from RAM
0x1068    add  a2, a2, a0    advance to the next destination row
```

Register `a0` first holds the address of `stride` and then its value. Changing the bytes at `0x8000` after the `lw` leaves `a0` unchanged. In the C source, `stride` is volatile. The loop uses `pitch`, a local copy of the value read once before the loop.

The four-byte word `stride` is aligned on a four-byte boundary. In little-endian order, 127 is `7F 00 00 00` and 128 is `80 00 00 00`. In this build, **Before load** returns to the end of event 5. On the new branch, event 6 is the RAM patch and event 7 is the `lw`. On the original branch, event 6 is still the `lw`.

## How the debugger resolves addresses

[Clang and LLD](../scripts/build_examples.py) compile and link the C program and [startup code](../firmware/start.S) into one ELF file. For each `PT_LOAD` segment the [loader](../core/elf.rs) copies the file contents into RAM and zeroes the remaining bytes. This initializes the framebuffer without adding any CPU stores to the pixel history.

The ELF symbol table places `framebuffer` at `0x10000` and `stride` at `0x8000`. The DWARF line table maps `0x1058` to [line 18 of harbor.c](../firmware/harbor.c#L18). The build script converts the line table into PC ranges. If the ELF's SHA-256 digest differs from the one in the source map, the debugger hides the C locations. Other compiler versions can produce different addresses and event numbers.

The startup code sets `sp` to `0x20000` and calls `main`. At the end of `main`, `jalr zero, 0(ra)` jumps to the address in `ra`, `0x1010`. The destination register `zero` is `x0`. It discards the return address that `jalr` would normally save. The next instruction, `ebreak`, halts the emulator.

## What it costs to rewind

Copying all 128 KiB of RAM at each of the 61,938 events would take about 7.56 GiB. A single RV32I instruction can change at most one general-purpose register or four bytes of memory.

The [trace engine](../core/trace.rs) saves the old PC, stop state and fields that changed. Undoing one instruction takes constant time. Each framebuffer byte has an ordered list of write events. A binary search finds the entries up to the cursor.

Every 4,096 events the engine saves RAM and the registers in a checkpoint. A seek from the nearest preceding checkpoint replays at most 4,095 events. Creating a branch costs more because the engine copies the events, indexes and checkpoints up to the fork point.

In the [native benchmark](architecture.md#native-measurement), the trace used 5,416,928 bytes. The median time was 99.3 µs to undo the entire run and 24.3 µs to seek to a random event. These figures exclude browser rendering.

**Branches** reports the live machine and allocated buffer capacity of each branch. The benchmark counts only the logical size of the recorded data. A session can hold four branches including the original, with up to 250,000 events per branch and 500,000 across the session.
