# XCF Platform Flash PROMs

Xilinx XCF PROMs are programmed **directly over their own JTAG** — no FPGA
in the chain required. Uses the native 16-bit IEEE 1532 instruction set,
24-bit array addressing, and 32-byte frames; BTC, CCB, SUCR and DONE
registers are written and verified.

Supported: XCF01S/02S/04S, XCF08P/16P/32P.

## Wiring

PROM JTAG pins: **TCK, TMS, TDI, TDO, GND**, plus the cable
reference-voltage pin when provided. Power the PROM from the board —
never back-power through the cable; match the JTAG bank voltage.

## Detect

```sh
openFPGALoader -c xilinxPlatformCableUsb_alt --detect
openFPGALoader -c digilent_hs3 --detect
```

XCF32P shows IDCODE `0x05059093` with a 16-bit IR (4 version bits are
ignored).

## Program an `.mcs`

```sh
# PROM alone in the chain
openFPGALoader -c xilinxPlatformCableUsb_alt -f --verify image.mcs

# PROM at index N of a mixed chain
openFPGALoader -c xilinxPlatformCableUsb_alt --index-chain 1 -f --verify image.mcs
```

The image must fit the PROM (XCF32P = 4 MiB); the last 32-byte frame is
padded with `0xff`. Revision 0 and standard slave-serial config mode are
used — intended for an FPGA configured as master serial.

## Dump

```sh
openFPGALoader -c xilinxPlatformCableUsb_alt --index-chain 0 --dump-flash xcf32p.bin
```

Reads full physical capacity: 1 MiB (XCF08P), 2 MiB (XCF16P), 4 MiB
(XCF32P).

## Notes

- XCF-P devices must not enter Pause-IR/Pause-DR during ISC operations.
- Full-chip erase can exceed one minute; every array is unlocked.
- Multiple stored revisions and custom CCB modes are not yet exposed.
