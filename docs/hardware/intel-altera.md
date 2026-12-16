# Intel / Altera

Exposure paths: Cyclone-family → vendor AS/PS config protocol over JTAG
(bridge `.rbf.gz` for SPI flash); MAX10 → internal flash via POF/SVF;
old Cyclone II / MAX II → SVF playback.

## Cyclone (CYC1000, C10LP-RefKit, DE0, DE0-Nano, …)

SRAM accepts `.svf` and `.rbf`; Quartus generates both:

```qsf
set_global_assignment -name ON_CHIP_BITSTREAM_DECOMPRESSION OFF
set_global_assignment -name GENERATE_RBF_FILE ON
set_global_assignment -name GENERATE_SVF_FILE ON
```

```bash
# sof → svf
quartus_cpf -c -q 12.0MHz -g 3.3 -n p design.sof design.svf
# sof → rbf (decompression must be OFF — JTAG mode can't decompress)
quartus_cpf --option=bitstream_compression=off -c design.sof design.rbf

openFPGALoader -b cyc1000 design.svf     # or .rbf
```

SPI flash (EPCQ) takes `.rpd` or `.rbf`:

```bash
quartus_cpf -o auto_create_rpd=on -c -d EPCQ16A -s 10CL025YU256C8G design.svf design.jic
openFPGALoader -b cyc1000 -r design_auto.rpd
```

!!! warning
    Real-time decompression is **not supported in JTAG mode** — keep
    `ON_CHIP_BITSTREAM_DECOMPRESSION OFF`.

## MAX10 (step-max10_v1, analogMax)

Internal flash is five sectors — `CFM0..2` (bitstreams) + `UFM0..1`
(user data):

![MAX10 internal flash layout](../figs/max10_flash-memory.png)

| Method | File | Speed | Use |
|---|---|---|---|
| SVF | `.svf` | slowest | **required for SRAM load** |
| POF | `.pof` | fastest | internal flash write |
| raw bin | any | fast | arbitrary UFM data |

```bash
# SRAM (only via SVF)
openFPGALoader -b step-max10_v1 design.svf

# flash, whole array or selected sectors
openFPGALoader -b step-max10_v1 -f design.pof
openFPGALoader -b step-max10_v1 -f --flash-sector UFM1,CFM0,CFM2 design.pof

# raw binary into UFM (offset in bytes from UFM start)
openFPGALoader -b step-max10_v1 -f -o 0x1000 firmware.bin
```

`--flash-sector` takes a comma list of `UFM0,UFM1,CFM0,CFM1,CFM2`;
omitted → whole flash erased/reprogrammed. `CFM2`/`CFM1` can extend the
user area depending on configuration mode.

## Old boards (Cyclone II, MAX II CPLD)

SVF only:

```bash
openFPGALoader -c usb-blaster design.svf
```
