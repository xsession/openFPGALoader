# Advanced usage

Options and tricks beyond the everyday commands. See the
[CLI reference](cli-reference.md) for the complete option set.

## Reset the FPGA

```bash
openFPGALoader [options] -r
```

## Unstable JTAG reads

Sample TDO on the falling edge instead of the rising edge:

```bash
openFPGALoader [options] --invert-read-edge
```

## Bitstream from STDIN

Pipe the image in; `--file-type` is then **required** (no filename to
sniff):

```bash
cat design.bit | openFPGALoader --file-type bit -b <board>
```

Works over a network too:

```bash
# FPGA side
nc -lp 5000 | openFPGALoader --file-type bit -b <board>
# bitstream side
nc -q 0 <host> 5000 < design.bit
```

## Bypass extension-based file detection

`--file-type <ext>` overrides the extension lookup — also useful when the
file has a misleading name.

## FT231X / FT232R bitbang pins

These adapters have no MPSSE engine; JTAG is bit-banged on GPIO pins and
you must supply the mapping `TDI:TDO:TCK:TMS` (pin IDs 0–7 or names):

```bash
openFPGALoader -c ft232RL --pins=TDI:TDO:TCK:TMS design.bit
```

| ID | name | | ID | name |
|---|---|---|---|---|
| 0 | TXD | | 4 | DTR |
| 1 | RXD | | 5 | DSR |
| 2 | RTS | | 6 | DCD |
| 3 | CTS | | 7 | RI |

## Raw writes at an arbitrary flash offset

`-o`/`--offset` (with `-f`) writes a raw binary anywhere in external SPI
flash — Xilinx, Lattice ECP5/nexus/iCE40, Anlogic, Efinix:

```bash
openFPGALoader -b <board> -f -o 0x10000 firmware.bin
```

## Boards with two SPI flashes

`--target-flash primary|secondary|both` selects the chip; `--dump-flash`
without `--file-size` dumps from `--offset` to end-of-chip when the model
is known:

```bash
openFPGALoader -b kcu105 -f --target-flash primary --detect
openFPGALoader -b kcu105 -f --target-flash primary --dump-flash backup.bin
openFPGALoader -b kcu105 -f --target-flash secondary \
  --dump-flash --file-size 0x400000 sec.bin
openFPGALoader -b kcu105 -f --target-flash secondary \
  --secondary-bitstream image.bin
```

## Alternative SPI-over-JTAG directory

Override where bridge bitstreams are searched:

```bash
export OPENFPGALOADER_SOJ_DIR=/somewhere/with/spiOverJtag_xc7a35t.bit.gz
# or per-invocation:
OPENFPGALOADER_SOJ_DIR=/somewhere openFPGALoader -b <board> -f image.bit
```

`OPENFPGALOADER_DATA_DIR` overrides the whole data root instead — see
[CLI reference](cli-reference.md#environment-variables).
