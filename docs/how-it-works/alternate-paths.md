# Theory of operation — direct SPI, DFU, XVC

Three execution paths that avoid the JTAG chain scan entirely, for boards
where a chain is impossible, inconvenient, or unnecessary.

## Direct SPI

**When:** the programmer's GPIO pins are wired straight to the
configuration flash — typical for iCE40 boards, also Efinix and GateMate
SPI setups. Board catalog entries carry `COMM_SPI`, or force it with
`--spi` on an FTDI cable.

```mermaid
flowchart LR
    cli["main.cpp"] --> direct["direct SPI path"]
    direct --> flash["FlashInterface"]
    flash --> algo["SPIFlash algorithms"]
    algo --> adapter["FTDI SPI adapter"]
    adapter --> mem["configuration flash"]
```

- No TAP, no IDCODE, no chain — the FPGA is not involved; the board boots
  from flash content afterwards.
- The `SPIFlash` engine is identical to the JTAG-backed one (JEDEC ID,
  protection, erase, page-write, verify); only byte transport differs.
- With no identification step, `-b`/`-c` matters more: the entry carries
  the SPI pin map (CS/SCK/MOSI/MISO, optional HOLDn/WPn). Detection
  failures → check pins, not the FPGA.
- Direct SPI cannot load SRAM — iCE40 `.bin` goes straight to flash.

## DFU

**When:** the board has a **USB bootloader** speaking DFU — ULX3S/ULX4M
(LD/LS), OrbTrace, similar. Hold the board in DFU mode at power-up; it
appears as a USB DFU device, no JTAG hardware needed.

```mermaid
flowchart TD
    cli["main.cpp"] --> dfu["DFU cable adapter"]
    dfu --> usb["USB DFU control + bulk transfers"]
    usb --> boot["board bootloader"]
    boot --> config["configuration memory / FPGA fabric"]
```

- Selected by `--dfu` or a `COMM_DFU` board entry (catalog supplies USB
  VID/PID; `--altsetting` overrides the DFU interface).
- The adapter owns the USB class protocol: detach, download transactions,
  status polls — a different transport contract, no bit shifting.
- The bootloader places the image into config memory or fabric.

## XVC — Xilinx Virtual Cable

XVC moves JTAG scan operations over TCP/IP (default port 3721,
`--port`). openFPGALoader implements **both ends**:

```mermaid
flowchart LR
    subgraph remote["remote machine"]
        rcli["XVC client"]
    end
    subgraph local["machine with the cable"]
        srv["XVC server mode"] --> jif["JtagInterface"] --> probe["local cable"]
    end
    rcli <-->|"TCP :3721"| srv
    probe --> chain["target JTAG chain"]
```

- **Client** (`-c xvc-client --ip <host> [--port N]`): a remote endpoint
  looks like a local `JtagInterface` — detection, dispatch, flash all
  behave as with a physical cable; only bits cross the network.
- **Server** (compiled XVC server support): hosts the endpoint and routes
  requests through a *local* cable — how a lab machine shares its probe.

## Remote bitbang and SVF

- **Remote bitbang** (`remoteBitbang_client`) drives JTAG through OpenOCD's
  `remote_bitbang` driver over TCP — GPIOs on another machine.
- **SVF playback** (`svf_jtag`, SVF inputs for several vendors) executes a
  recorded IEEE 1149.1 script bit by bit through any JTAG transport.

## MCU JTAG

Some Xilinx/AMD SoCs expose an ARM microcontroller on the same chain.
`--conmcu` connects to the MCU TAP instead of the fabric; `--mcufw <file>`
programs its firmware. Chain mechanics identical — different TAP, different
vendor driver.

## Choosing the path

| Situation | Path |
|---|---|
| Standard dev board, JTAG header | JTAG (default) |
| No JTAG, FTDI wired to flash | direct SPI |
| USB bootloader button | DFU |
| JTAG hardware on another machine | XVC / remote bitbang |
| Vendor SVF script only | SVF |
| SoC microcontroller | JTAG + `--conmcu`/`--mcufw` |

## Further reading

- [Overview](overview.md) — the four paths in context
- [CLI reference](../guide/cli-reference.md) — mode options
- [Cable list](../compatibility/cables.md) — every transport keyword
