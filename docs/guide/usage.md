# Usage tutorial

The operations you will actually run, in learning order. Every section ends
with the command. Full option set: [CLI reference](cli-reference.md).

> **Prerequisite** — sanity check first:
>
> ```bash
> openFPGALoader --list-boards   # your board is listed
> openFPGALoader --scan-usb     # your cable appears
> ```

## 1. Load SRAM (volatile)

```bash
openFPGALoader -b <board> design.bit
openFPGALoader -c <cable> --fpga-part xc7a35tcsg324 design.bit   # no board entry
```

The design runs immediately and vanishes on power-off. `-m` is implied.

## 2. Write flash (persistent)

```bash
openFPGALoader -b <board> -f design.bit
```

Internally: JEDEC ID → unprotect → erase → page-program → relock → reset.
On Xilinx this first loads a temporary
[SPI-over-JTAG bridge](../how-it-works/spi-over-jtag.md) — see
[flash programming](../how-it-works/flash-programming.md).

File formats per vendor: Xilinx `.bit`/`.bin`/`.mcs`, Lattice
`.bit`/`.jed`/`.mcs`, Intel `.svf`/`.rbf`/`.rpd`/`.pof`, Gowin `.fs`, Efinix
`.hex`/`.bin`, Anlogic `.bit`/`.svf`, iCE40 `.bin` — details in the
[hardware notes](../hardware/xilinx.md).

## 3. Verify the write

```bash
openFPGALoader -b <board> -f --verify design.bit
```

Reads the flash back and compares. For SRAM, `--verify` uses vendor readback
where supported.

## 4. Dump the flash

```bash
openFPGALoader -b <board> --dump-flash backup.bin                 # whole chip
openFPGALoader -b <board> --dump-flash -o 0x100000 tail.bin       # offset → end
openFPGALoader -b <board> --dump-flash -o 0x1000 --file-size 0x2000 win.bin
```

Size is auto-detected from the JEDEC database when the chip is known.
Lattice MachXO2/3 dumps the **internal** NVCM (CFG+UFM pages); MAX10 dumps
its internal flash.

## 5. Erase the flash

```bash
openFPGALoader -b <board> --bulk-erase
```

> **Warning** — Lattice MachXO2/3: plain `--bulk-erase` uses mask `ALL`,
> which also erases the **feature row** and can make the board look bricked.
> Scope it instead:
>
> ```bash
> openFPGALoader -b <board> --bulk-erase --flash-sector CFG
> ```
>
> Recovery: [MachXO3 field note](../debug/machxo3-recovery-after-bulk-erase.md).

MAX10 internal flash takes a sector list:

```bash
openFPGALoader -b step-max10_v1 -f --flash-sector UFM1,CFM0,CFM2 design.pof
```

## 6. Detect: what is the tool seeing?

```bash
openFPGALoader -b <board> --detect                  # chain (+ flash with -f)
openFPGALoader -c <cable> --detect -v               # verbose: IDCODEs, IR len
openFPGALoader --detect-external-flash              # external flash model
openFPGALoader --list-flash                         # supported flash chips
```

`--detect` changes nothing — it is the first command to run when anything
looks wrong.

## 7. Write raw data at an offset

For soft-core firmware or data areas, without touching the bitstream:

```bash
openFPGALoader -b <board> -f -o 0x10000 firmware.bin
```

Works on Xilinx, Lattice (ECP5/nexus/iCE40), Anlogic, and Efinix external
flash.

## 8. Boards with two flash chips

UltraScale boards (KCU105/116, VCU118/128, …) have primary + secondary SPI
flashes:

```bash
openFPGALoader -b kcu105 -f --target-flash secondary --detect
openFPGALoader -b vcu118 -f --target-flash both \
  --bitstream primary.mcs --secondary-bitstream secondary.mcs   # SPIx8
```

## 9. Multi-device JTAG chains

When the FPGA shares its chain (bridge CPLD, XCF PROM, …), pick the target
by zero-based index:

```bash
openFPGALoader -c <cable> --index-chain 1 -f image.mcs
```

Run `--detect -v` first to see the numbered chain; absorb passive devices
with `--misc-device <idcode,irlen,name>`.

## 10. Full example — Artix-7 board

```bash
openFPGALoader -b nexys_a7_50 --detect -f -v          # see chain + flash
openFPGALoader -b nexys_a7_50 -m design.bit           # load and watch it run
openFPGALoader -b nexys_a7_50 --dump-flash backup.bin # back up flash
openFPGALoader -b nexys_a7_50 -f --verify design.bit  # write, verified
# power-cycle — board now boots from flash
```

```mermaid
flowchart LR
    S["--detect -v"] --> M["-m SRAM load"]
    M --> D["--dump-flash backup"]
    D --> F["-f --verify flash write"]
    F --> P["power-cycle → boots from flash"]
```

## Where to go next

- [GUI app](gui.md) — the same operations from a desktop interface
- [Advanced usage](advanced-usage.md) — STDIN bitstreams, FT231X/FT232R
  bitbang pins, negative-edge sampling, `OPENFPGALOADER_SOJ_DIR`
- [CLI reference](cli-reference.md) — every option, grouped
- [Troubleshooting](troubleshooting.md) — when a step fails
- [Theory of operation](../how-it-works/overview.md) — what each step does
  inside
