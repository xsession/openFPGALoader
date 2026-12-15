# Theory of operation — overview

What openFPGALoader actually does between `openFPGALoader -b board
image.bit` and a configured FPGA. Written for operators who want to trust
the tool and for developers who want to know which layer owns what.

## The memories an FPGA has

| Memory | Location | Volatile | Flag |
|---|---|---|---|
| **SRAM fabric** | inside the FPGA | yes | `-m` *(default)* |
| **SPI config flash** | external chip, or behind a JTAG bridge | no | `-f` |
| **Internal NVM** | on-die (Lattice NVCM, MAX10 flash, Gowin user flash) | no | `-f` / vendor options |
| **BPI flash** | external parallel chip (some Xilinx boards) | no | `-f` |

SRAM load is instant but dies with power; flash write is slower
(erase → program → verify) but boots the board on power-up. A file valid
for both defaults to SRAM — pass `-f` explicitly.

## One command, four execution paths

`src/main.cpp` dispatches every request into exactly one path:

```mermaid
flowchart LR
    op["operator / CI"] --> cli["openFPGALoader"]
    cli --> mode{"mode?"}
    mode -->|default / -b / -c| jtag["JTAG"]
    mode -->|--spi / COMM_SPI| spi["Direct SPI"]
    mode -->|--dfu / COMM_DFU| dfu["DFU"]
    mode -->|--xvc| xvc["XVC client"]
    jtag & spi & dfu & xvc --> tgt["FPGA · CPLD · flash"]
```

| Path | Picked by | Needs | Page |
|---|---|---|---|
| JTAG | default | scannable JTAG chain | [JTAG transport](jtag-transport.md) |
| Direct SPI | `--spi`, `COMM_SPI` board | FTDI pins wired to flash | [SPI / DFU / XVC](alternate-paths.md) |
| DFU | `--dfu`, `COMM_DFU` board | USB bootloader | [SPI / DFU / XVC](alternate-paths.md) |
| XVC | `--xvc` | TCP endpoint speaking XVC | [SPI / DFU / XVC](alternate-paths.md) |

## The JTAG lifecycle

```mermaid
sequenceDiagram
    participant O as Operator
    participant M as main.cpp
    participant J as Jtag engine
    participant A as Cable adapter
    participant D as Vendor driver
    participant P as Parser
    participant H as Hardware

    O->>M: board/cable + file + operation
    M->>M: resolve catalog defaults
    M->>J: build transport + engine
    J->>A: TAP reset, chain scan
    A->>H: TCK/TMS/TDI waveforms
    H-->>A: TDO: IDCODEs
    M->>D: dispatch on target IDCODE
    D->>P: parse bitstream
    P-->>D: normalized payload
    D->>J: IR/DR scans
    J->>H: program / verify
    H-->>M: status
```

1. **Options** → `arguments` struct (board/cable, file, `WR_SRAM`/
   `WR_FLASH`/`RD_FLASH`, frequencies).
2. **Catalog** — `-b` resolves through `src/utils/board.hpp` (cable, FPGA
   part, pins, mode, flash); `-c` through `src/utils/cable.hpp`. CLI flags
   always beat catalog defaults.
3. **Transport** — `src/protocols/jtag.cpp` builds a cable adapter from
   `src/cables/` (FTDI MPSSE/bitbang, XPCU, CMSIS-DAP, J-Link, USB-Blaster,
   DFU, GPIO bitbang, XVC, remote bitbang, SVF).
4. **Chain detection** — TAP reset, shift IDCODEs until the all-ones
   terminator; see [JTAG transport](jtag-transport.md).
5. **Vendor dispatch** — IDCODE → `src/utils/part.hpp` → vendor class in
   `src/vendors/` (Xilinx, Lattice, Gowin, Altera, Efinix, Anlogic,
   Cologne Chip).
6. **Parse** — extension or `--file-type` picks a parser in `src/parsers/`;
   parsers transform data only, never touch hardware.
7. **Program** — SRAM: vendor config sequence. Flash: expose the flash
   (direct SPI / JTAG bypass / SOJ bridge), then the generic lifecycle —
   see [flash programming](flash-programming.md).
8. **Report** — progress and diagnostics; exit code reflects success.

## Two things that are easy to get wrong

- **Support is compiled in.** Boards, cables, parts, and flash models are
  static C++ catalogs filtered by CMake `ENABLE_*` flags.
  `--list-*` shows exactly what *this binary* has — a source file in the
  tree does not imply your package supports it.
- **Runtime assets are installed data.** Bridge bitstreams, ISE `.cor`
  files, and XPCU firmware live in `share/openFPGALoader/` and are found
  via `OPENFPGALOADER_DATA_DIR`, then `<exe>/share/openFPGALoader`,
  `<exe>/../share/openFPGALoader`, cwd variants, then the compiled-in
  prefix. `OPENFPGALOADER_SOJ_DIR` narrows the override to bridges only.
  An archive missing these files is an incomplete deployment.

## Failure map

| Symptom | Stage to inspect |
|---|---|
| no cable / permission error | transport, OS driver, udev |
| `JTAG init failed`, no IDCODE | TAP reset, clocking, wiring |
| wrong/missing device | chain interpretation, `--index-chain` |
| "Unsupported device" | part catalog, build flags |
| file rejected | parser (format, compression, order) |
| `Read ID failed`, erase hang | flash exposure (bridge) or flash model |
| "bridge not found" | data directory / packaging |

Deeper: [visual guide](../development/architecture/visual-guide.md) and
[runtime flows](../development/architecture/runtime-flows.md) in Internals.

## Reading order

- [JTAG transport](jtag-transport.md) — TAP, IDCODE, chains, BYPASS
- [Flash programming](flash-programming.md) — JEDEC ID, erase/write/verify
- [SPI-over-JTAG bridges](spi-over-jtag.md) — the bridge that opens flash
- [Direct SPI, DFU, XVC](alternate-paths.md) — the non-JTAG paths
