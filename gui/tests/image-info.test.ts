// Image headers and the start-up register: images are built here byte by byte, after the formats' own rules.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compareWithChip, readImage } from '../shared/imageInfo';
import { diagnose, statusWord } from '../shared/startupDoctor';

const words = (...list: number[]) => list.flatMap(w => [(w >>> 24) & 255, (w >>> 16) & 255, (w >>> 8) & 255, w & 255]);
const field = (key: string, text: string) => [key.charCodeAt(0), (text.length + 1) >> 8, (text.length + 1) & 255, ...Buffer.from(text), 0];
const ARTIX35 = 0x0362d093;
const packets = (id: number, ctl0 = 0) => words(0xffffffff, 0x000000bb, 0x11220044, 0xffffffff, 0xaa995566, 0x20000000, 0x30018001, id, 0x3000c001, 0x40, 0x3000a001, ctl0, 0x30004000, 0x50000004, 1, 2, 3, 4);
const bit = (id: number, ctl0 = 0) => Uint8Array.from([0, 9, 0x0f, 0xf0, 0x0f, 0xf0, 0x0f, 0xf0, 0x0f, 0xf0, 0, 0, 1,
  ...field('a', 'top;UserID=0XFFFFFFFF;COMPRESS=TRUE;Version=2024.1'), ...field('b', '7a35tcpg236'), ...field('c', '2026/01/02'), ...field('d', '10:20:30'), 0x65, 0, 0, 0, 72, ...packets(id, ctl0)]);
const intelHex = (data: Uint8Array) => {
  const record = (at: number, type: number, body: number[]) => { const all = [body.length, at >> 8, at & 255, type, ...body]; return ':' + [...all, -all.reduce((a, b) => a + b, 0) & 255].map(v => v.toString(16).padStart(2, '0')).join('').toUpperCase(); };
  const lines = [record(0, 4, [0, 0])];
  for (let at = 0; at < data.length; at += 16) lines.push(record(at, 0, [...data.subarray(at, at + 16)]));
  return new TextEncoder().encode([...lines, record(0, 1, [])].join('\n'));
};

test('a Xilinx .bit names its part, design, date and IDCODE', () => {
  const info = readImage(bit(ARTIX35));
  assert.deepEqual([info.part, info.design, info.built, info.idcode, info.encrypted, info.compressed], ['7a35tcpg236', 'top', '2026/01/02 10:20:30', ARTIX35, undefined, true]);
  assert.equal(readImage(bit(ARTIX35, 0x40)).encrypted, true);
});

test('the same data as raw .bin and inside an .mcs', () => {
  const raw = Uint8Array.from(packets(ARTIX35));
  assert.equal(readImage(raw).idcode, ARTIX35);
  const flash = readImage(intelHex(raw));
  assert.equal(flash.idcode, ARTIX35); assert.match(flash.format, /^Flash image \.mcs/);
});

test('the image is held against the chip that JTAG found, whatever its revision', () => {
  const info = readImage(bit(ARTIX35));
  assert.equal(compareWithChip(info, [{ idcode: '0x1362d093', model: 'xc7a35' }]).fits, true);
  const wrong = compareWithChip(info, [{ idcode: '0x3631093', model: 'xc7a100' }]);
  assert.equal(wrong.fits, false); assert.match(wrong.text, /another chip/);
  assert.equal(compareWithChip(info, []).fits, null);
});

test('Gowin and Lattice images, and one it cannot read', () => {
  const fs = `//Part Number: GW2AR-LV18QN88C8/I7\n//Created Time: Fri Jan  2 2026\n${'1'.repeat(64)}\n1010010111000011\n0000011000000000000000000000000000000000000000000000100000011011\n`;
  const gowin = readImage(new TextEncoder().encode(fs));
  assert.deepEqual([gowin.part, gowin.idcode], ['GW2AR-LV18QN88C8/I7', 0x81b]);
  const lattice = readImage(Uint8Array.from([0xff, 0, ...Buffer.from('Part: LFE5U-25F-6CABGA381\0'), 0xff, 0xff, 0xff, 0xff, 0xbd, 0xb3, 0xff, 0xff, 0xe2, 0, 0, 0, 0x41, 0x11, 0x10, 0x43]));
  assert.deepEqual([lattice.part, lattice.idcode], ['LFE5U-25F-6CABGA381', 0x41111043]);
  assert.equal(readImage(Uint8Array.from([1, 2, 3, 4]), 'a.rbf').format, 'not recognised');
  assert.equal(readImage(new Uint8Array()).format, 'not recognised');
});

test('the start-up register in words', () => {
  const ok = 0x5000790c | 0x70;                             // INIT, DONE, EOS, GWE, master SPI
  assert.equal(diagnose(ok).started, true);
  const says = (word: number) => diagnose(word).points.join(' ');
  assert.match(says(0x50009900), /another chip/);            // ID error
  assert.match(says(0x50001901), /checksum/);
  assert.match(says(0x50001900), /no valid image/);          // ready, SPI, DONE low
  assert.match(says(0x50001d00), /JTAG only/);
  assert.match(says(0x50000900), /INIT_B is held low/);
  assert.match(says(0x50003900), /something on the board holds it down/);
  assert.match(diagnose(0xffffffff).headline, /No answer/);
  assert.equal(statusWord('\u001b[32mRegister raw value: 0x5000190c\u001b[0m'), 0x5000190c);
});
