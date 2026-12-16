# Anlogic

Exposure path: JTAG with the FPGA's internal JTAG-to-SPI bypass — no SOJ
bridge. Tested on Sipeed Lichee Tang.

Supports `.bit` (SRAM + SPI flash) and `.svf`.

```bash
openFPGALoader -m -b licheeTang /path/to/design.bit    # SRAM (default)
openFPGALoader -f -b licheeTang /path/to/design.bit    # SPI flash
openFPGALoader -b licheeTang /path/to/design.svf       # SVF playback
```

## Producing `.svf`

Anlogic TD: *Tools → Device Chain* → add the bit file → *Create svf*.

Or with [prjtang](https://github.com/mmicko/prjtang):

```bash
mkdir build && cd build && cmake ../ && make
tangbit --input /path/to/design.bit --svf design.svf
```
