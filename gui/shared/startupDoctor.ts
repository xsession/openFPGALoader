// Why a Xilinx 7-series FPGA did not start: its configuration status register in words (UG470, "Status Register").
export interface Diagnosis { started: boolean; headline: string; points: string[] }

const MODES = ['Master Serial', 'Master SPI (flash)', 'Master BPI (parallel flash)', 'reserved', 'Master SelectMAP', 'JTAG only', 'Slave SelectMAP', 'Slave Serial'];

/** Reads the word out of openFPGALoader's text: "Register raw value: 0x5000190c" or a bare hex word. */
export function statusWord(output: string): number | null {
  const found = output.match(/raw value:?\s*(0x[0-9a-f]{1,8})\b/i) ?? output.match(/^\s*(0x[0-9a-f]{8})\s*$/im);
  return found ? Number(found[1]) >>> 0 : null;
}

export function diagnose(word: number): Diagnosis {
  const bit = (at: number) => ((word >>> at) & 1) === 1;
  const mode = (word >>> 8) & 7;
  if (word === 0 || word === 0xffffffff) return { started: false, headline: 'No answer from the chip',
    points: ['The register reads as all zeros or all ones. Check that the FPGA core supply is on, that the JTAG cable sits right and that the chain index is the FPGA.'] };
  const points: string[] = [];
  const done = bit(14);
  if (bit(15)) points.push('The image is for another chip: its IDCODE does not match. Build it for this part.');
  if (bit(16)) points.push('Decryption failed: the image is encrypted, or its key is not the one in this chip.');
  if (bit(0)) points.push('The checksum of the image did not match. It was cut off or damaged on the way: lower the configuration clock, check the flash wiring, write the flash again and verify it.');
  const failed = points.length > 0;
  if (!done && bit(13)) points.push('The chip has let go of DONE, but the pin stays low: something on the board holds it down, or its pull-up is missing.');
  else if (!done && !failed) {
    if (!bit(11)) points.push('The chip still clears its memory (INIT is not complete): PROGRAM_B is held low, or a supply is missing or rises too slowly.');
    else if (!bit(12)) points.push('INIT_B is held low from outside: configuration waits until it goes high.');
    else if (mode === 5) points.push('The mode pins say JTAG only: the chip does not read the flash by itself. Set M[2:0] to 001 for an SPI flash.');
    else if (mode === 1) points.push('The chip is ready and reads the SPI flash, but found no valid image: the flash is empty, the image was written to the wrong address, or it was made for another bus width.');
    else if (mode === 6 || mode === 7) points.push('The chip waits for another device to send the image: check that this device started and that its clock arrives.');
    else points.push('The chip is ready but no valid image arrived.');
  }
  if (done && !bit(4)) points.push('DONE is high but the start-up sequence has not ended: it waits for a clock, or for an MMCM or DCI to lock.');
  if (done && bit(4) && !bit(6)) points.push('The flip-flops are still write-protected (GWE is low).');
  if (bit(17)) points.push('The chip was too hot: the XADC reports over-temperature.');
  points.push(`Mode pins: ${mode.toString(2).padStart(3, '0')}, ${MODES[mode]}.`);
  const started = done && bit(4) && !failed;
  return { started, headline: started ? 'The FPGA has started' : done ? 'DONE is high, but not everything is well' : 'The FPGA is not configured (DONE is low)', points };
}
