# Xilinx / AMD

Exposure path: **SPI-over-JTAG bridge** for flash (see
[SOJ bridges](../how-it-works/spi-over-jtag.md)); direct JTAG for SRAM.
The `-b` board entry supplies cable + `--fpga-part` equivalent; unsupported
boards can still be driven with `--fpga-part <device+package>` (e.g.
`xc7a35tcsg324`).

!!! note
    - Spartan Edge Accelerator Board has only a pin header — a cable must
      be supplied (`-c`).
    - Spartan-3 keeps the flash as an **independent JTAG device**: use
      `--index-chain` to reach FPGA (RAM) or flash (R/W) separately.
    - Zynq boards (7000/MPSoC): boot mode must be JTAG (ZedBoard JP7→JP11
      to GND); SPI flash is not reachable through PL.
    - Alchitry: bitstream bus width must be 1 or 2 — its flash cannot do
      quad.

!!! warning
    `.bin` loads to **SRAM by default** — the same extension is used for
    soft-core firmware. Check `-m`/`-f` when writing CPU firmware to flash.

## Bitstreams

`.bit` is Vivado's default output — nothing special needed.

```bash
openFPGALoader -b arty impl/arty.runs/impl_1/arty.bit    # SRAM
```

`.bin` requires enabling `-bin_file` in Vivado (Tools → Settings →
Bitstreams) or `set_property STEPS.WRITE_BITSTREAM.ARGS.BIN_FILE true
[get_runs impl_1]` in the Tcl flow.

## Flash images

`.bit`, `.bin`, and `.mcs` are supported with `-f`. `.mcs` comes from
`write_cfgmem` — interface and size depend on the flash:

```tcl
write_cfgmem -format mcs -interface spix4 -size 16 \
  -loadbit "up 0x0 design.bit" -loaddata "" \
  -file design.mcs -force
```

```bash
vivado -nolog -nojournal -mode batch -source script.tcl -tclargs myproject
openFPGALoader -f -b arty design.mcs
```

## Dual-SPIx8 boards (UltraScale)

VCU118/KCU116-style boards carry two flashes; generate two `.mcs` with
`-interface spix8` and program both:

```bash
openFPGALoader -b vcu118 -f --target-flash both \
  --bitstream design_primary.mcs --secondary-bitstream design_secondary.mcs

# or one chip with arbitrary data:
openFPGALoader -b vcu118 -f --target-flash secondary --bitstream data.bin
```

`--target-flash` defaults to `primary`; see
[usage §8](../guide/usage.md#8-boards-with-two-flash-chips).
