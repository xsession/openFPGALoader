# Quick start

Two commands between you and a programmed FPGA. Assumes openFPGALoader is
[installed](install.md).

## 1. Program a board

Pick a board from the [board list](../compatibility/boards.md) or
`openFPGALoader --list-boards`:

```bash
openFPGALoader -b my_board design.bit    # SRAM (volatile)
openFPGALoader -b my_board -f design.bit # flash (persistent)
```

`-m` (SRAM) is the default when the file fits both; `-f` writes flash.

## 2. Or pick the cable directly

No board entry? Select a cable from the
[cable list](../compatibility/cables.md) or `--list-cables`:

```bash
openFPGALoader -c my_cable design.bit
openFPGALoader -c my_cable -f design.bit
```

Several FTDI adapters connected? `-d /dev/ttyUSB0` selects one; without it
the first is used.

## 3. Check what the tool sees

```bash
openFPGALoader -b my_board --detect -f -v
```

`--detect` prints the JTAG chain (IDCODE, family, model) and, with `-f`,
the flash chip — without changing anything.

```mermaid
flowchart LR
    A["install"] --> B["--list-boards<br/>--scan-usb"]
    B --> C["-b board design.bit"]
    C --> D{"works?"}
    D -->|yes| E["done — or -f for flash"]
    D -->|no| F["Troubleshooting"]
```

Next: the [usage tutorial](usage.md) for flash writes, dumps, and erases;
[Troubleshooting](troubleshooting.md) when something fails; or jump to
[Theory of operation](../how-it-works/overview.md) to see what just happened
on the wire.
