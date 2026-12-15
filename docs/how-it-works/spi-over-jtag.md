# Theory of operation — SPI-over-JTAG bridges

Many FPGAs cannot reach their own configuration flash over JTAG: the
boundary-scan port is not wired to the SPI pins. openFPGALoader solves
this with a **bridge** — a tiny FPGA design loaded into SRAM first that
connects JTAG **USER** instructions to the board's SPI flash pins. Once
running, the tool talks to the flash by shifting SPI commands and data
through the JTAG chain.

## Who needs a bridge

| Family | Flash access over JTAG |
|---|---|
| Xilinx 7-series / Spartan-6/7 / UltraScale | **bridge required** |
| Efinix Trion / Titanium | **bridge required** |
| Altera Cyclone | **bridge required** (`.rbf.gz`) |
| Lattice ECP5 / CrossLink-NX / Certus(-Pro)-NX | internal JTAG-to-SPI bypass |
| Lattice iCE40 | direct FTDI-to-SPI on most boards |
| Lattice MachXO2/3 | internal NVCM — no flash chip |
| Anlogic, Cologne Chip | internal JTAG-SPI bypass |
| Intel EPCS/EPCQ | vendor AS/PS protocol |

The bridge is a bitstream like any other, shipped as installed runtime
data:

```text
share/openFPGALoader/
├── spiOverJtag_<part>.bit.gz          # e.g. spiOverJtag_xc7a35tcsg324.bit.gz
├── bpiOverJtag_<part>.bit.gz          # BPI variants
└── from_ise/spartan-6/<model>_spi.cor # Spartan-6 ISE bridges
```

The filename must match the target's `device+package` catalog string.
Resolution: `OPENFPGALOADER_DATA_DIR` → `<exe>/share/openFPGALoader` →
`<exe>/../share/openFPGALoader` → cwd → compiled prefix;
`OPENFPGALOADER_SOJ_DIR` overrides the bridge dir only; `--bridge`/`-B`
forces a specific file and disables auto-detection.

!!! note
    Bundled bridges are **single-wire** (MOSI/MISO) for maximum board
    compatibility — quad-mode flash I/O through a bridge is not supported.

## Step by step

```mermaid
sequenceDiagram
    participant T as openFPGALoader
    participant J as JTAG engine + cable
    participant F as FPGA SRAM
    participant B as SOJ bridge
    participant S as SPI flash

    T->>J: select target, request flash access
    J->>F: load SOJ bridge bitstream
    F-->>J: done=1
    T->>J: shift IR: USER4
    J->>B: shift 7 bytes in
    B-->>J: version string out ("02.00" on v2)
    T->>T: pick v1 or v2 framing
    T->>J: shift IR: USER1
    J->>B: SPI CMD + address (bit-reversed per byte)
    B->>S: clock on real SPI pins
    S-->>B: JEDEC ID / status / data
    B-->>J: response bits
    J-->>T: decoded transaction
```

1. **Bridge load** — programmed into SRAM exactly like a `-m` load; the
   application design is gone until re-loaded.
2. **Version probe** — USER4 returns the version: v2 cores answer ASCII
   `"02.00"`; v1 returns a number or nothing (read as `1.000000`).
3. **SPI transactions** — every flash command (RDID `0x9F`, READ
   `0x03/0x13`, PAGE-PROGRAM `0x02`, SECTOR-ERASE `0x20/0xD8`, status) is
   translated to JTAG scans; bytes are **bit-reversed per byte** (SPI is
   MSB-first, JTAG DR is LSB-first).
4. **Read-back alignment** — response bits emerge at a phase set by the
   BYPASS padding in front of the target; the decoder re-aligns the
   shifted stream across JTAG bytes. Getting this wrong yields
   "valid-looking garbage" IDs (the classic `0x905d0c88` —
   [SOJ v2 RDID alignment](../debug/soj-v2-rdid-alignment.md)).

## SOJ v1 vs v2

| | v1 | v2 |
|---|---|---|
| Families | 7-series, Spartan-6/7 (older bridges) | UltraScale/UltraScale+/ZynqMP, newer cores |
| Framing | one raw bit-reversed byte per SPI byte | packetized: header byte carries length |
| Version endpoint | USER4, numeric | USER4, ASCII `"02.00"` |
| Quirk | some bridges rewrite RDID→RFP (`0x5F`), so the flash answers a different ID (alias DB entries) | packets >31 bytes use extended length |

Version is **auto-detected** after every bridge load: probe USER4; if the
v1 probe fails, fall back to v2 packets; if the first RDID fails, probe
USER1–USER3 (custom bridges use other USER instructions). Detection must
not depend on verbose logging — a bug that made it do exactly that was
fixed; see the [SOJ review](../debug/soj-review.md).

## Spartan-6 `.cor` bridges

Spartan-6 bridges are ISE `.cor` files under
`src/transport_db/spiOverJtag/from_ise/spartan-6/`. The tool prefers a
`.cor` matching the FPGA model+package and falls back to
`spiOverJtag_<part>.bit.gz`.

## Failure signatures

| Signature | Stage |
|---|---|
| `Open file ... spiOverJtag_*.bit.gz` missing | data dir / packaging — check `OPENFPGALOADER_SOJ_DIR` |
| bridge loads (`done 1`) but version reads `00…`/`ff…` | USER scans dead: post-config startup, family USER map, or transport decode — [Spartan-6 XPCU investigation](../debug/spartan6-xpcu-spi-investigation.md) |
| version OK, RDID garbage (`0x905d0c88`) | RX alignment / chain shift — [SOJ v2 RDID](../debug/soj-v2-rdid-alignment.md) |
| version OK, RDID valid, erase/write hangs | flash model missing, protection, or bridge timing — [M25P40 stall](../debug/spartan6-hs3-m25p40-write-stall.md) |
| `Unknown key HW_TIMEOUT` with a non-bridge `.bit` | you passed an app bitstream as `--bridge`; drop the flag |

> **Warning** — a dead USER4 version endpoint means the SPI format is
> irrelevant: the failure is in the bridge or JTAG framing, not the flash.

## Building bridges

New-part bridges are built with the target family's toolchain (Vivado/ISE,
Quartus, Efinity) from `src/transport_db/spiOverJtag/` — procedure in
[adding SPI-over-JTAG bridges](../development/adding-support/spi-over-jtag-bridges.md).
