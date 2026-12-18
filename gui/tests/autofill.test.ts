// The form filled from the programmers: openFPGALoader --scan-usb / --detect / --list-boards output recorded on a
// Sipeed USB Debugger (FT2232) with a Gowin GW2A-18 behind it, plus made-up chains for the other cases.
//   npm test   (tsx --test tests/*.test.ts)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { boardsForFpga, parseBoardList, planAutofill, programmerKeyOf } from '../shared/autofill';
import type { ProgrammerDetectResponse, ScannedProgrammer } from '../shared/types';

const boardList = `board name                 cable_name         fpga_part
arty_a7_35t                digilent           xc7a35tcsg324
arty_a7_100t               digilent           xc7a100tcsg324
LD-KONFEKT                 Undefined          LFE5U-12F-6BG256C
tangnano                   ch552_jtag         Undefined
tangnano20k                ft2232             Undefined
tangnano9k                 ft2232             Undefined
tangprimer20k              ft2232             Undefined
tangprimer25k              ft2232             Undefined`;
const boards = parseBoardList(boardList);

const sipeed: ScannedProgrammer = { bus: '001', device: '027', vidPid: '0x0403:0x6010', probeType: 'FTDI2232', manufacturer: 'SIPEED',
  serial: '2025030317', product: 'USB Debugger', openError: '', matchingCables: ['ft2232', 'ft2232_b', 'digilent'] };
const jlink: ScannedProgrammer = { bus: '001', device: '019', vidPid: '0x1366:0x0101', probeType: 'jlink_base', manufacturer: 'SEGGER',
  serial: '000260118149', product: 'J-Link', openError: '', matchingCables: [] };
const detect = (devices: ProgrammerDetectResponse['devices']): ProgrammerDetectResponse => ({ devices, output: '', errorOutput: '', code: 0, command: [] });
const gowin = { index: 0, idcode: '0x81b', manufacturer: 'Gowin', family: 'GW2A', model: 'GW2A(R)-18(C)', irlength: '8' };

test('the board list keeps the FPGA part, Undefined as empty', () => {
  assert.deepEqual(boards[0], { name: 'arty_a7_35t', cable: 'digilent', fpgaPart: 'xc7a35tcsg324' });
  assert.equal(boards.find(b => b.name === 'tangnano20k')!.fpgaPart, '');
});

test('boards carrying a detected FPGA: Gowin optional letters, Xilinx without the larger parts', () => {
  assert.deepEqual(boardsForFpga(gowin, boards).map(b => b.name), ['tangnano20k', 'tangprimer20k']);
  assert.deepEqual(boardsForFpga({ index: 0, manufacturer: 'xilinx', family: 'artix a7 35t', model: 'xc7a35' }, boards).map(b => b.name), ['arty_a7_35t']);
  assert.deepEqual(boardsForFpga({ index: 0, model: 'GW1NR-9(C)' }, boards).map(b => b.name), ['tangnano9k']);
});

test('one programmer answers: cable, serial and the boards to pick from (two carry a GW2A-18)', () => {
  const key = programmerKeyOf(sipeed);
  const plan = planAutofill([jlink, sipeed], { [key]: 'ft2232' }, { [key]: detect([gowin]) }, boards);
  assert.deepEqual(plan.patch, { board: '', cable: 'ft2232', usbSerialNum: '2025030317', busdevNum: '', indexChain: '' });
  assert.deepEqual(plan.boardsByProgrammer[key], ['tangnano20k', 'tangprimer20k']);
  assert.match(plan.message, /Gowin GW2A\(R\)-18\(C\) found; cable ft2232 filled in.*tangnano20k, tangprimer20k/);
});

test('exactly one board carries the FPGA: the board is filled in instead of the cable', () => {
  const key = programmerKeyOf(sipeed);
  const plan = planAutofill([sipeed], { [key]: 'ft2232' }, { [key]: detect([{ index: 0, manufacturer: 'Gowin', model: 'GW1NR-9(C)' }]) }, boards);
  assert.deepEqual(plan.patch, { board: 'tangnano9k', cable: '', usbSerialNum: '2025030317', busdevNum: '', indexChain: '' });
});

test('a chain of two: the index of the FPGA a board carries; a board part fills --fpga-part', () => {
  const digilent = { ...sipeed, manufacturer: 'Digilent', product: 'Digilent USB Device', serial: '<none>' };
  const key = programmerKeyOf(digilent);
  const arm = { index: 0, idcode: '0x4ba00477', manufacturer: 'ARM', irlength: '4' };
  const artix = { index: 1, manufacturer: 'xilinx', family: 'artix a7 100t', model: 'xc7a100' };
  const plan = planAutofill([digilent], { [key]: 'ft2232' }, { [key]: detect([arm, artix]) }, boards);
  assert.equal(plan.patch?.indexChain, '1');
  assert.equal(plan.patch?.busdevNum, '1:27');           // no usable serial: bus:device
  // arty_a7_100t's cable is digilent, not ft2232: no board, but its part
  assert.equal(plan.patch?.board, '');
  assert.equal(plan.patch?.fpgaPart, 'xc7a100tcsg324');
});

test('nothing answers, or two programmers do: nothing is filled', () => {
  const none = planAutofill([sipeed], {}, {}, boards);
  assert.equal(none.patch, undefined);
  const other = { ...sipeed, device: '030', serial: 'X1' };
  const two = planAutofill([sipeed, other], {}, { [programmerKeyOf(sipeed)]: detect([gowin]), [programmerKeyOf(other)]: detect([gowin]) }, boards);
  assert.equal(two.patch, undefined);
  assert.match(two.message, /2 programmers/);
});
