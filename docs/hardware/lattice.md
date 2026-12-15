# Lattice

Exposure paths differ per family — this is the family with the most
variety. No SOJ bridge is used for MachXO internal NVCM; ECP5/Nexus reach
external flash through the FPGA's own JTAG-to-SPI path; iCE40 is usually
direct FTDI-to-SPI.

## Family × memory matrix

| Family | Volatile | Non-volatile |
|---|---|---|
| MachXO2 | `.bit` → SRAM | `.jed` → internal Flash/NVCM |
| MachXO3L / MachXO3LF | `.bit` → SRAM | `.jed` → internal NVCM/Flash |
| MachXO3D | `.bit` → SRAM | `.jed` + `--flash-sector` |
| iCE40 | — (`.bin` is flash-only) | direct SPI flash |
| ECP5 / Certus-NX / CrossLink-NX | `.bit` → SRAM | `.bit`/`.bin`/`.mcs` → external SPI |
| ECP3 | `.bit` → SRAM | external SPI write **not supported** |

## MachXO2 / MachXO3 (internal NVCM)

`.jed` is Diamond's default export — use it for internal Flash/NVCM.
**Do not pass `--bridge`**: programming goes through the Lattice
JTAG/ISC flow, not a SOJ bitstream.

```bash
openFPGALoader -b machXO3SK -f impl1/design.jed
openFPGALoader -c <cable> -f impl1/design.jed
# MachXO3D Breakout needs a sector:
openFPGALoader -b <board> -f --flash-sector CFG0 impl1/design.jed
```

Boards: `machX02EVN`, `machX03EVN`, `machXO3SK`. `.bit` also works for
MachXO2 internal flash; for MachXO3L/LF prefer `.jed`.

Diamond `.jed` files may carry `NOTE EBR_INIT DATA` (BRAM init),
`NOTE END CONFIG DATA`, `NOTE TAG DATA` (NVCM1/UFM pages — an all-zero
trailing block is a Diamond artifact and is skipped), and
`NOTE FEATURE_ROW`. A `UFM section out of bounds` error on MachXO3LF-9400
means a stale/foreign `.jed` — see
[Troubleshooting](../guide/troubleshooting.md).

Erase/dump the internal memory:

```bash
openFPGALoader -b <board> --bulk-erase                      # mask ALL
openFPGALoader -b <board> --bulk-erase --flash-sector CFG   # scoped
openFPGALoader -b <board> --flash-sector UFM --bulk-erase
openFPGALoader -b <board> --dump-flash machxo_internal.bin  # CFG+UFM pages
```

> **Warning** — `ALL` erases the **feature row** too; the board can look
> bricked (`JTAG-NOP`). Recovery:
> [MachXO3 field note](../debug/machxo3-recovery-after-bulk-erase.md).
> Supported sectors: `CFG`, `UFM`, `FEATURE`, `SRAM`, `ALL`.

SRAM load: enable *Bitstream file* in Diamond's export options, then

```bash
openFPGALoader -b machXO3SK impl1/design.bit
```

## iCE40

`.bin` from nextpnr/Yosys is the default; programming is **direct SPI to
the flash** — `-b` is required (no chain detection):

```bash
openFPGALoader -b ice40_generic /path/to/design.bin
```

Most iCE40 boards share the FTDI↔SPI pinout (`ice40_generic` covers
them). The iCE40HXXK-EVB has no onboard programmer — wire it manually:

| FTDI | iCE40HXXK-EVB pin |
|---|---|
| SI (ADBUS1) | 8 |
| SCK (ADBUS0) | 9 |
| SO (ADBUS2) | 7 |
| CS (ADBUS4) | 10 |
| RST (ADBUS6) | 6 |
| DONE (ADBUS7) | 5 |

## ECP5 / Certus-NX / CrossLink-NX / Nexus

```bash
openFPGALoader -b <board> -m design.bit      # SRAM (default)
openFPGALoader -b <board> -f design.bit      # external SPI flash
openFPGALoader -b <board> -f design.mcs      # PROM File export from Diamond
openFPGALoader -b <board> --dump-flash flash_dump.bin
```

External-flash dumps auto-size from the JEDEC database; `--file-size`
only for shorter windows or unknown chips. ECP3 cannot write external
SPI flash.
