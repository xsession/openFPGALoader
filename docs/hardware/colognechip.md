# Cologne Chip (GateMate)

Exposure paths: **direct JTAG** for configuration, **internal
JTAG-to-SPI bypass** for flash over JTAG, and **shared-SPI** when the
programmer and FPGA sit on the same flash pins.

## Targets

- GateMate Evaluation Board — `-b gatemate_evb_jtag` or
  `-b gatemate_evb_spi`
- GateMate Programmer — `-c gatemate_pgm` (`gatemate_pgm_spi` for SPI)

Files: `*.bit` and ASCII `*.cfg`.

## Configuration modes (CFG_MD[3:0])

| Mode | Pins | Command |
|---|---|---|
| JTAG | `0xC` | `openFPGALoader -b gatemate_evb_jtag design.cfg.bit` |
| SPI passive | `0x4` | `openFPGALoader -b gatemate_evb_spi design.cfg.bit` |

Cable variants: `-c gatemate_pgm` (JTAG) / `-b gatemate_pgm_spi` (SPI).

## Flash access

**Via JTAG bypass** (FPGA held in JTAG mode `0xC`; FPGA will not
autostart):

```bash
openFPGALoader -c gatemate_pgm -f design.cfg.bit
```

**Via shared SPI** (programmer holds FPGA in reset; any CFG mode — use
`0x0` SPI-active if the FPGA should boot afterwards):

```bash
openFPGALoader -b gatemate_pgm_spi -f design.cfg.bit
```

Both accept `-o <offset>` to place data anywhere in the flash.
