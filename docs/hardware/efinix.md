# Efinix

Exposure paths: **direct SPI** for the SPI kits (no chain detection
possible — `-b` required); **JTAG + SOJ bridge** for Trion/Titanium flash
writes.

## SPI kits — direct SPI

`.hex` is Efinity's default export. The cable talks to the flash directly:

```bash
openFPGALoader -b fireant /path/to/project/outflow/design.hex
openFPGALoader -b xyloni_spi /path/to/project/outflow/design.hex
```

## Trion / Titanium — JTAG

`.bin` loads to SRAM; `.hex` writes flash through the SOJ bridge. Tested
with J-Link BASE:

```bash
openFPGALoader --cable jlink_base -m /path/to/design.bin
openFPGALoader --cable jlink_base --fpga-part ti60f225 -f /path/to/design.hex
```

!!! note
    Multi-device chains (`--index-chain`) are **not supported** for
    SPI-flash writes on this path.
