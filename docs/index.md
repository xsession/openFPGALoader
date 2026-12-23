# openFPGALoader

openFPGALoader is a cross-platform command-line utility that programs FPGAs
(and some CPLDs) over JTAG, direct SPI, USB DFU, or a virtual JTAG link. It
supports Xilinx/AMD, Intel/Altera, Lattice, Gowin, Efinix, Anlogic, and
Cologne Chip hardware on Linux, Windows, macOS, and OpenBSD.

```bash
openFPGALoader -b arty design.bit          # load volatile SRAM
openFPGALoader -b arty -f design.bit       # write persistent flash
openFPGALoader -c digilent_hs3 design.bit  # pick the cable directly
```

A desktop **Control Center** GUI is also shipped in the
[releases](https://github.com/xsession/openFPGALoader/releases) for Windows
and Linux — see the [GUI app](guide/gui.md) tutorial page.

## Two ways through these docs

| You want to… | Start here |
|---|---|
| **Program a board** — install, pick a cable, flash a bitstream, fix mistakes | [Tutorial](guide/install.md): Install → Quick start → Usage |
| **Understand the machine** — JTAG chains, flash lifecycle, SPI-over-JTAG bridges | [Theory of operation](how-it-works/overview.md) |

## The system in one picture

```mermaid
flowchart TB
    subgraph host["Your machine"]
        cli["openFPGALoader CLI<br/>or Control Center GUI"]
        data["share/openFPGALoader<br/>bridges · firmware · drivers"]
    end

    subgraph paths["Execution paths"]
        jtag["JTAG chain<br/>(default)"]
        spi["Direct SPI"]
        dfu["USB DFU"]
        xvc["XVC / remote bitbang"]
    end

    subgraph board["Target board"]
        fpga["FPGA / CPLD"]
        flash["Configuration flash<br/>SPI NOR · internal NVCM · XCF PROM"]
    end

    cli --> paths
    data -.->|bridge bitstreams| jtag
    jtag -->|IDCODE scan → vendor driver| fpga
    jtag -.->|SPI-over-JTAG bridge| flash
    spi --> flash
    dfu --> fpga
    xvc --> jtag
```

One command, four paths: **JTAG** identifies the chain by IDCODE and
dispatches to a vendor driver; **direct SPI** wires the cable straight to the
flash; **DFU** talks to a USB bootloader; **XVC** tunnels JTAG scans over
TCP/IP. Flash writes — on any path — run the same lifecycle: identify the
chip by JEDEC ID, unprotect, erase, program, verify.

## Find your hardware

- [Boards](compatibility/boards.md) · [FPGAs](compatibility/fpgas.md) ·
  [Cables](compatibility/cables.md) — generated support matrices
- [Hardware notes](hardware/xilinx.md) — per-vendor file formats, gotchas,
  and recipes
- [`--list-boards` / `--list-cables` / `--list-fpga`](guide/cli-reference.md)
  print exactly what your binary supports

## Community

[github.com/xsession/openFPGALoader](https://github.com/xsession/openFPGALoader) ·
[#openFPGALoader on libera.chat](https://web.libera.chat/#openFPGALoader)

## Licence

openFPGALoader is released under the Apache License 2.0.
