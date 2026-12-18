// What the form gets from the programmers on the USB bus: after the scan and openFPGALoader's own `--detect`
// (a read-only JTAG IDCODE scan), pick the programmer, its cable, the chain index and, when only one known board
// carries the detected FPGA, the board. No I/O here; App.tsx runs the scan and the detects.

import type { DetectedFpga, OperationForm, ProgrammerDetectResponse, ScannedProgrammer } from './types.js';

export interface BoardEntry {
  name: string;
  cable: string;
  fpgaPart: string;
}

/** `--list-boards`: "board name  cable_name  fpga_part" rows after a header. */
export function parseBoardList(output: string): BoardEntry[] {
  return output.split(/\r?\n/).slice(1).map(line => line.trim().split(/\s+/)).filter(cols => cols[0] && !cols[0].startsWith('-'))
    .map(([name, cable = '', fpgaPart = '']) => ({ name, cable, fpgaPart: /^undefined$/i.test(fpgaPart) ? '' : fpgaPart }));
}

/** FPGA of boards whose list entry names none (Gowin: the part is picked from the IDCODE). */
const BOARD_FPGA: Record<string, string> = {
  tangnano: 'GW1N-1', tangnano1k: 'GW1NZ-1', tangnano4k: 'GW1NSR-4C', tangnano9k: 'GW1NR-9C', tangnano20k: 'GW2AR-18C',
  tangprimer20k: 'GW2A-18C', tangprimer25k: 'GW5A-25', tangmega138k: 'GW5AST-138', tangmega138kpro: 'GW5AST-138',
  tangconsole: 'GW5AT-60', runber: 'GW1N-4', tec0117: 'GW1NR-9'
};

const squash = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');

/** The detected model as a pattern: "GW2A(R)-18(C)" means GW2A or GW2AR, -18 or -18C. */
function modelPattern(model: string): RegExp {
  const parts = model.toLowerCase().split(/(\([a-z0-9]+\))/).filter(Boolean).map(part => {
    const optional = /^\(([a-z0-9]+)\)$/.exec(part);
    return optional ? `(?:${optional[1]})?` : part.replace(/[^a-z0-9]/g, '');
  });
  return new RegExp(`^${parts.join('')}`);
}

/** Known boards that carry this FPGA. */
export function boardsForFpga(device: DetectedFpga, boards: BoardEntry[]): BoardEntry[] {
  const model = device.model?.trim();
  if (!model) return [];
  const pattern = modelPattern(model);
  return boards.filter(board => {
    const part = board.fpgaPart || BOARD_FPGA[board.name.toLowerCase()] || '';
    if (!part) return false;
    const text = squash(part);
    // a board's part must be this model, not a larger one sharing its prefix (xc7a35 vs xc7a35t: ok; GW2A-18 vs GW2A-18 only)
    return pattern.test(text) && !/^\d/.test(text.replace(pattern, ''));
  });
}

export interface AutofillResult {
  /** Fields to set; undefined when nothing is clear enough to fill. */
  patch?: Partial<OperationForm>;
  message: string;
  /** Per programmer key: boards that carry its FPGA (for the board buttons). */
  boardsByProgrammer: Record<string, string[]>;
}

const usable = (serial: string) => serial.trim().length > 0 && !serial.trim().startsWith('<');
const busdev = (p: ScannedProgrammer) => `${Number(p.bus)}:${Number(p.device)}`;
export const programmerKeyOf = (p: ScannedProgrammer) => `${p.bus}:${p.device}:${p.vidPid}`;

/** The FPGA of a chain worth programming: the only device, or the only one a known board carries. */
function chosenDevice(devices: DetectedFpga[], boards: BoardEntry[]): DetectedFpga | undefined {
  if (devices.length === 1) return devices[0];
  const withBoards = devices.filter(device => boardsForFpga(device, boards).length > 0);
  if (withBoards.length === 1) return withBoards[0];
  const fpgas = devices.filter(device => device.family || device.model);
  return fpgas.length === 1 ? fpgas[0] : undefined;
}

export function planAutofill(
  programmers: ScannedProgrammer[],
  cables: Record<string, string>,
  detections: Record<string, ProgrammerDetectResponse | undefined>,
  boards: BoardEntry[]
): AutofillResult {
  const boardsByProgrammer: Record<string, string[]> = {};
  const found: Array<{ programmer: ScannedProgrammer; cable: string; devices: DetectedFpga[] }> = [];
  for (const programmer of programmers) {
    const key = programmerKeyOf(programmer);
    const detection = detections[key];
    if (!detection || detection.code !== 0 || detection.devices.length === 0) continue;
    const device = chosenDevice(detection.devices, boards);
    boardsByProgrammer[key] = device ? boardsForFpga(device, boards).map(board => board.name) : [];
    found.push({ programmer, cable: cables[key] ?? '', devices: detection.devices });
  }
  if (found.length === 0) {
    return { boardsByProgrammer, message: programmers.length ? 'No FPGA answered on the scanned programmers; choose the cable by hand.' : 'No USB programmers were detected.' };
  }
  if (found.length > 1) {
    return { boardsByProgrammer, message: `${found.length} programmers have an FPGA behind them: choose one with its "Use this programmer" button.` };
  }

  const { programmer, cable, devices } = found[0];
  const device = chosenDevice(devices, boards);
  const which = usable(programmer.serial) ? { usbSerialNum: programmer.serial, busdevNum: '' } : { usbSerialNum: '', busdevNum: busdev(programmer) };
  const indexChain = devices.length > 1 && device ? String(device.index) : '';
  const name = device ? [device.manufacturer, device.model || device.family].filter(Boolean).join(' ') : `${devices.length} devices`;
  const carriers = device ? boardsForFpga(device, boards) : [];
  const onThisCable = carriers.filter(board => !cable || board.cable === cable);
  const probe = programmer.product || programmer.vidPid;

  if (onThisCable.length === 1) {
    const board = onThisCable[0];
    return {
      boardsByProgrammer,
      patch: { board: board.name, cable: '', ...which, indexChain },
      message: `${probe}: ${name} found; board ${board.name} filled in (its cable and FPGA come with it).`
    };
  }
  const parts = [...new Set(carriers.map(board => board.fpgaPart).filter(Boolean))];
  return {
    boardsByProgrammer,
    patch: { board: '', cable, ...which, indexChain, ...(parts.length === 1 ? { fpgaPart: parts[0] } : {}) },
    message: `${probe}: ${name} found; cable ${cable || '(choose one)'} filled in` +
      (carriers.length > 1 ? `. Boards with this FPGA: ${carriers.map(board => board.name).join(', ')}; pick one if it is yours.` : '.')
  };
}
