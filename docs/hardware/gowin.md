# Gowin

Exposure path: JTAG for SRAM/flash on supported boards; `--external-flash`
for MSPI-connected SPI flash in bscan mode.

## GW1N boards

`.fs` is Gowin IDE's default export — the same file serves SRAM and flash,
so `-m`/`-f` picks the destination:

```bash
openFPGALoader -m -b tangnano20k impl/pnr/design.fs   # SRAM
openFPGALoader -f -b tec0117 impl/pnr/design.fs       # flash
```

Board names: `tec0117`, `tangnano`, `tangnano1k`, `tangnano4k`,
`tangnano9k`, `tangnano20k`, `tangprimer20k`, `runber`, `brs-100-gw1nr9`,
`epm11` (TEC0117, RUNBER, BRS-100-GW1NR9, EPM11 also do `-f`).

```mermaid
flowchart LR
    fs["design.fs"] --> m{"-m or -f?"}
    m -->|"-m SRAM"| sram["volatile fabric"]
    m -->|"-f flash"| flash["persistent config"]
    m -.->|"--external-flash"| mspi["MSPI SPI flash"]
```

## User flash

Gowin FPGAs carry extra user-flash space reachable from the fabric and
the JTAG interface:

```bash
openFPGALoader --write-flash design.fs --user-flash user.bin
```

!!! warning
    Experimental — based on reverse-engineered JTAG protocol; could
damage the device in some circumstances.

!!! note
    If the FPGA is not detected after a bitstream flash, `JTAGSEL_N`
    (GW1N-4K pin 08) may be consumed as GPIO — pull it low at power-up
    ([UG292](https://www.gowinsemi.com.cn/data/doc/EN/UG292%20GW1N-4%20Series%20FPGA%20SUG.pdf)).
