# Theory of operation — JTAG transport

JTAG (IEEE 1149.1) is the default path: it identifies every device on a
chain, configures the FPGA in SRAM, and — through a bridge — reaches the
configuration flash. This page is the model the tool implements, so you can
read its output and diagnose failures.

## TAP and the four signals

| Signal | Role |
|---|---|
| **TCK** | clock — all transitions happen on its edges |
| **TMS** | TAP state select — sequences move the TAP between states |
| **TDI** | data in — bits shifted into the device |
| **TDO** | data out — bits shifted out |

The TAP has 16 states; three matter in practice: **Test-Logic-Reset**
(TMS high for five clocks), **Shift-DR**, **Shift-IR**. The `Jtag` engine
(`src/protocols/jtag.cpp`) owns this bookkeeping; adapters only deliver
waveforms and sample TDO.

```mermaid
stateDiagram-v2
    [*] --> TLR: TMS=1 ×5 clocks
    TLR --> SDR: capture → shift → update
    TLR --> SIR: capture → shift → update
    SDR --> TLR
    SIR --> TLR
    note right of SDR
        data register: IDCODE, config bits, SPI bytes
    end note
    note right of SIR
        instruction register: select next DR
    end note
```

## IDCODE: how devices identify themselves

Each device shifts out a 32-bit IDCODE, **LSB first**:

```text
 31      28 27          20  19        5 4      1 0
┌──────────┬───────────────┬───────────┬───┐
│ Version  │  Part number  │Manufacturer│ '1│
└──────────┴───────────────┴───────────┴───┘
```

The manufacturer field (bits 4:1) is the quick fingerprint:

| Manufacturer | bits 4:1 | LSB-first low byte |
|---|---|---|
| Xilinx/AMD | 0x049 | `0x93` |
| Lattice | 0x021 | `0x43` |
| Intel/Altera | 0x06E | `0x6E` |
| Gowin | 0x40D | `0x1B` |
| Efinix | 0x53C | `0x35` |
| Anlogic | 0x61A | `0x35` |

The full 32 bits are matched against `src/utils/part.hpp`, which also
stores each part's **IR length** (6 bits for 7-series/Spartan-6, 8 for
ECP5/iCE40/MachXO, up to 14 for some Virtex-4). The 4 version bits vary
between silicon revisions and are masked when classifying.

## Chain detection

A chain is devices in series — one TDO feeds the next TDI:

```text
TDO ┌──────────────┐  ┌──────────────┐  ┌──────────────┐
    │  device 0    │  │  device 1    │  │ device N     │
──> │  (TMS,TCK,   ├──┤              ├──┤              │ ──> TDI
    │   TDI)       │  │              │  │              │
    └──────────────┘  └──────────────┘  └──────────────┘
```

1. TAP reset (TMS high ×5).
2. Shift the IDCODE instruction into each IR (lengths known from catalog),
   then shift DR bits out and read TDO.
3. Continue until a whole word of `1`s — the **terminator** — ends the
   chain.
4. Split the stream into 32-bit IDCODEs; look each up in the catalog.
   Unknown words become `misc` devices or are absorbed by
   `--misc-device <idcode,irlen,name>`.

The result is a *logical* chain — an ordered device list with IDCODEs and
IR lengths. `--index-chain N` selects the Nth (zero-based) as target;
bridge CPLDs and passive devices can shift the numbering, which is why
`--detect -v` exists.

## BYPASS: keeping the rest of the chain quiet

While programming device *k*, bits still pass *through* every other device.
Each non-target must sit in **BYPASS** (1 input bit = 1 output bit). The
engine automatically pads the correct number of BYPASS bits **before** and
**after** the selected target on every DR scan.

A one-bit mistake in this padding looks exactly like a vendor bug, a flash
timeout, or a bad read edge — the data reaches the wrong shift register or
arrives shifted. Chain order, IR lengths, padding, and selected index all
live in `Jtag`.

## IR and DR in one line each

- **Shift-IR** loads the instruction register; vendor drivers speak
  instruction *names* (`IDCODE`, `USER1`, `ISC_ENABLE`, `JPROGRAM`,
  `JSTART`) mapped to bit patterns per family (multi-byte LSB-first when
  IR > 8 bits).
- **Shift-DR** moves the payload — IDCODEs, SRAM config bits, or
  bit-reversed SPI bytes for SOJ bridges.

## Cable adapters

`JtagInterface` (`src/protocols/jtagInterface.hpp`) is the stability
boundary — adapters turn "shift these bits" into hardware traffic:

| Adapter | Technology | Notes |
|---|---|---|
| FTDI MPSSE | FT2232/4232/HS2/HS3 engine | Digilent, bus blaster, most FTDI boards |
| FTDI bitbang | FT231X/FT232R GPIO | needs `--pins TDI:TDO:TCK:TMS` |
| Xilinx Platform Cable USB | Cypress FX2 + CPLD | firmware upload, bulk transfers, control fallback — [field notes](../debug/xpcu/technical-reproduction.md) |
| CMSIS-DAP | DAPLink protocol | LPC-Link2, Sipeed, i5/i9 |
| J-Link | SEGGER protocol | BASE/PRO |
| USB-Blaster I/II/III | Altera cables | FX2 or FT245 |
| DFU | USB DFU | non-JTAG — see [other paths](alternate-paths.md) |
| GPIO bitbang | libgpiod, Jetson | Linux only |
| Remote bitbang | OpenOCD `remote_bitbang` TCP | |
| XVC client | Xilinx Virtual Cable TCP | see [other paths](alternate-paths.md) |
| SVF | SVF script playback | |
| CH347/CH552/Anlogic/ESP32-S3/GWU2X | vendor USB-JTAG | |

Adapters differ in **buffering** (bits per USB transaction), **clocking**
(requested vs real — the log prints both), and **edge sampling**
(`--invert-read-edge`). Batching changes both speed and electrical timing.

## Frequency and stability

`--freq` requests a clock in Hz; the log reports the *achieved* one —
several cables run far slower than requested. If IDCODEs come out unstable
or zero: lower `--freq` (100 kHz is a good probe), try
`--invert-read-edge`, check wiring/ground/voltage, and on Windows XPCU see
the [XPCU field notes](../debug/xpcu/windows-setup.md).

## Reading a detection log

```text
Jtag frequency : requested 6.00MHz    -> real 6.00MHz
found 1 devices
index 0:
    idcode 0x04028093
    manufacturer xilinx
    family spartan6
    model  xc6slx45T
    irlength 6
```

Everything before `found N devices` belongs to the cable adapter; after,
to the JTAG engine and part catalog. Use that split to decide *transport*
vs *chain* problems.

## Further reading

- [Flash programming](flash-programming.md) — what happens after detection
- [SPI-over-JTAG bridges](spi-over-jtag.md) — SRAM programming doubling as
  flash access
- [Visual guide](../development/architecture/visual-guide.md) — chain and
  BYPASS diagrams (Internals)
