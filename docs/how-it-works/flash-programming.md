# Theory of operation — flash programming

The non-volatile half of openFPGALoader: erase a region, write the
configuration image, leave the board bootable. Where the flash lives, how
it is identified, and the lifecycle every `-f` runs through.

## Where the flash lives

| Exposure path | Who uses it | How |
|---|---|---|
| **Direct SPI from cable** | iCE40, Efinix SPI kits, GateMate SPI | FTDI pins wired straight to flash; no FPGA JTAG |
| **Vendor JTAG-to-SPI bypass** | Lattice ECP5/CrossLink-NX/Certus-NX, Efinix JTAG, Anlogic, Cologne Chip | FPGA config port exposed on JTAG; SPI commands through the chain |
| **SPI-over-JTAG bridge** | Xilinx 7-series/Spartan-6/UltraScale, Efinix, Altera Cyclone | small bridge bitstream loaded into SRAM first; USER JTAG instrs drive SPI pins |
| **Internal NVM** | Lattice MachXO2/3 (NVCM), MAX10, Gowin user flash | FPGA programs its own on-die memory via vendor config protocol |
| **BPI flash** | some Xilinx Kintex/Artix | `BPIFlash` implements bidirectional-parallel |
| **Altera AS/PS** | Cyclone/Stratix/Arria/Eagle via EPCS/EPCQ | active/passive-serial over JTAG |

The key separation: **the vendor driver exposes the flash; the flash
engine programs it.** `SPIFlash`/`BPIFlash` implement generic memory
operations and do not care whether bytes arrive over FTDI SPI pins or a
JTAG USER instruction — one database and one erase/write/verify engine
serves every family.

```mermaid
flowchart LR
    subgraph drivers["vendor drivers (src/vendors)"]
        d1["expose flash<br/>direct SPI · bypass · SOJ bridge"]
    end
    subgraph engine["flash engine"]
        e1["JEDEC ID → unprotect<br/>→ erase → write → verify → relock"]
    end
    d1 --> e1
```

## Identifying the flash: JEDEC ID

RDID (`0x9F`) returns 4 bytes: `manufacturer | type | capacity | extra`.
Most chips are identified by the first three (24-bit JEDEC ID, e.g.
`0x20ba19` = Micron 256 Mbit); some return a 32-bit electronic signature.
The ID is looked up in `src/protocols/spiFlashdb.hpp`, which stores per
chip: capacity + sector geometry, erase granularity (4 KiB subsector /
64 KiB sector), protection layout (BP/TB bits, one-time-programmable
flags), quad-enable bit, and quirks like a global lock.

- Unknown ID → the tool prints the raw bytes plus a paste-ready database
  skeleton. Writes to unknown chips use generic fallback — the source of
  several "stuck after flash ID" bugs
  ([M25P40 note](../debug/spartan6-hs3-m25p40-write-stall.md)).
- Some Xilinx SOJ v1 bridges rewrite RDID (`0x9F`) into Read-Flash-
  Parameters (`0x5F`); affected chips have *alias* entries keyed on the
  RFP response — see [SOJ v2 RDID alignment](../debug/soj-v2-rdid-alignment.md).
- `--external-flash-type` forces a model by JEDEC ID or part name.

## The flash lifecycle

```mermaid
stateDiagram-v2
    [*] --> SelectPath
    SelectPath --> Identify: JEDEC RDID / --external-flash-type
    Identify --> CheckProtection
    CheckProtection --> Unprotect: region protected
    CheckProtection --> Erase: writable
    Unprotect --> Erase
    Erase --> Write
    Write --> Verify: --verify
    Write --> Finish: no verify
    Verify --> Finish: match
    Verify --> Error: mismatch/timeout
    Finish --> [*]
    Error --> [*]
```

1. **Select exposure path** — vendor driver decides direct SPI / JTAG
   bypass / SOJ bridge / internal memory (Xilinx loads the bridge here).
2. **Identify** — JEDEC RDID → model.
3. **Protection** — read status register; clear BP bits if needed, relock
   at the end. ST M25P's one-time TB bit is detected and worked around.
4. **Erase** — flash only flips `1→0`: 4 KiB subsectors when supported,
   else 64 KiB sectors. `--bulk-erase` erases everything.
5. **Write** — 256-byte pages from the parsed file at `--offset`.
   Internal-memory families run their vendor program sequence instead
   (Lattice ISC, MAX10 UFM/CFM, Gowin user flash).
6. **Verify** — `--verify` reads back and compares.
7. **Finish** — relock, restore requested reset state (`-r`).

## Offsets, sizes, dual flash

- `-o/--offset` — start address; write raw data (soft-core firmware)
  anywhere without touching the bitstream.
- `--file-size` — limit a dump; omitted → offset to end-of-chip when the
  model is known.
- `--target-flash primary|secondary|both` + `--secondary-bitstream` —
  UltraScale dual-SPIx8 boards.
- `--external-flash` — prefer external over internal storage;
  `--user-flash` — Gowin's separate user area.

## Erase granularity is family-specific

| Family | Erase units |
|---|---|
| External SPI NOR | 4 KiB subsectors / 64 KiB sectors / chip |
| Lattice MachXO2/3 | internal CFG/UFM pages + FEATURE row + SRAM |
| MAX10 | `CFM0..2` config + `UFM0..1` user sectors |
| Xilinx XCF PROM | full array (>1 min); per-array unlock |

> **Warning** — `--flash-sector ALL` on Lattice MachXO2/3 also erases the
> **feature row**; a blank feature row looks bricked (`JTAG-NOP`) though
> the chip is fine. Recovery:
> [MachXO3 field note](../debug/machxo3-recovery-after-bulk-erase.md).

## Quad mode

`--enable-quad`/`--disable-quad` need a quad-capable flash (JEDEC bit in
the database), a 4-data-line transport, and matching board wiring. The
bundled SOJ bridges are single-wire on purpose — when in doubt, stay
single.

## Reading a normal log

```text
JEDEC ID: 0x20ba19
Detected: Micron MT25QL256ABA 512 sectors size: 32Mb
Read flash status: DONE
Erase Flash: [====...] 100.00%
Writing:      [====...] 100.00%
```

Ends before `Erase Flash` → never identified/unprotected. Ends inside
`Writing` → timing, bridge, or sector map. `--dump-flash` + compare is
ground truth.

## Further reading

- [SPI-over-JTAG bridges](spi-over-jtag.md) — the exposure path that
  needs the most explanation
- [Adding an SPI flash chip](../development/adding-support/spi-flash-chips.md)
- [Adding FPGA/flash/board support](../development/adding-support/fpga-and-flash.md)
