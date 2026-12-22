// What an FPGA image says about itself: part, IDCODE, design, date, encryption. Reads, never changes.
export interface ImageInfo {
  format: string;
  part?: string;
  design?: string;
  built?: string;
  /** JTAG IDCODE the image checks for before it configures the chip */
  idcode?: number;
  encrypted?: boolean;
  compressed?: boolean;
  notes: string[];
}

const hex = (value: number) => `0x${(value >>> 0).toString(16).padStart(8, '0')}`;
const latin = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, Math.min(to, from + 4096)));
const u16 = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32 = (b: Uint8Array, at: number) => ((b[at] << 24) | (b[at + 1] << 16) | (b[at + 2] << 8) | b[at + 3]) >>> 0;

/** The bytes of an Intel HEX file from its first address on; gaps are filled like erased flash. */
export function fromIntelHex(text: string, limit = 64 * 1024 * 1024): Uint8Array {
  const parts: Array<[number, Uint8Array]> = [];
  let base = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.startsWith(':')) continue;
    const record = Uint8Array.from(line.slice(1).trim().match(/../g) ?? [], pair => parseInt(pair, 16));
    if (record.length < 5 || record.length < record[0] + 5) continue;
    const data = record.subarray(4, 4 + record[0]);
    if (record[3] === 0) parts.push([base + u16(record, 1), data]);
    else if (record[3] === 4) base = u16(data, 0) * 0x10000;
    else if (record[3] === 2) base = u16(data, 0) * 16;
    else if (record[3] === 1) break;
  }
  if (!parts.length) return new Uint8Array();
  const first = parts.reduce((low, [at]) => Math.min(low, at), Infinity);
  const last = parts.reduce((high, [at, data]) => Math.max(high, at + data.length), 0);
  const out = new Uint8Array(Math.min(last - first, limit)).fill(0xff);
  for (const [at, data] of parts) if (at - first + data.length <= out.length) out.set(data, at - first);
  return out;
}

/** Walks the configuration packets after the sync word up to the frame data. */
function xilinxPackets(b: Uint8Array, info: ImageInfo): boolean {
  let at = -1;
  for (let i = 0; i + 4 <= Math.min(b.length, 0x10000); i += 1) if (u32(b, i) === 0xaa995566) { at = i + 4; break; }
  if (at < 0) return false;
  // Spartan-6 counts in 16-bit words: its first packet after the sync word is 0x30A1 (write CMD) or a 0x2000 NOOP
  if ((u16(b, at) === 0x30a1 || u16(b, at) === 0x2000) && u16(b, at + 2) !== 0) {
    let id: number | undefined;
    for (let i = at; i + 6 <= Math.min(b.length, at + 400); i += 2) if (u16(b, i) === 0x31c2) { id = u32(b, i + 2); break; }
    if (id !== undefined) { info.idcode = id; return true; }
  }
  for (let i = at; i + 8 <= Math.min(b.length, at + 4096);) {
    const packet = u32(b, i);
    const type = packet >>> 29;
    if (type === 2) break;                                              // the frame data starts
    if (type !== 1) { i += 4; continue; }
    const write = ((packet >>> 27) & 3) === 2;
    const register = (packet >>> 13) & 0x3fff;
    const count = packet & 0x7ff;
    if (write && count) {
      const value = u32(b, i + 4);
      if (register === 0x0c) info.idcode = value;
      if (register === 0x05 && (value >>> 6) & 1) info.encrypted = true;  // CTL0.DEC
      if (register === 0x0b) info.encrypted = true;                       // CBC start value of the decryption
      if (register === 0x00 && count > 1) break;
      if (register === 0x0a) info.compressed = true;                      // MFWR writes one frame several times
    }
    i += 4 + 4 * count;
  }
  return true;
}

function xilinxBit(b: Uint8Array): ImageInfo | null {
  // length 9, a fixed field, length 1, then the fields a (design) to d (time)
  if (b.length < 20 || u16(b, 0) !== 9 || u16(b, 11) !== 1) return null;
  const fields: Record<string, string> = {};
  let at = 13;
  while (at + 3 < b.length && b[at] >= 0x61 && b[at] <= 0x64) {
    const size = u16(b, at + 1);
    fields[String.fromCharCode(b[at])] = latin(b, at + 3, at + 3 + size).replace(/\0.*$/s, '');
    at += 3 + size;
  }
  if (!fields.b) return null;
  const [design, ...rest] = (fields.a ?? '').split(';');
  const info: ImageInfo = { format: 'Xilinx .bit', part: fields.b, design, built: [fields.c, fields.d].filter(Boolean).join(' '), notes: [] };
  const tool = rest.find(entry => /^version=/i.test(entry.trim()));
  if (tool) info.notes.push(`Built with version ${tool.split('=')[1]}.`);
  if (rest.some(entry => /compress=true/i.test(entry))) info.compressed = true;
  xilinxPackets(b, info);
  return info;
}

function gowinFs(text: string): ImageInfo | null {
  const lines = text.slice(0, 200_000).split(/\r?\n/);
  if (!lines.some(line => /^1010010111000011/.test(line))) return null;   // the sync pattern A5C3
  const info: ImageInfo = { format: 'Gowin .fs', notes: [] };
  for (const line of lines) {
    const note = line.match(/^\/\/\s*(Part Number|Device|Created Time|Tool Version)\s*:\s*(.+)$/i);
    if (note?.[1].toLowerCase() === 'part number') info.part = note[2].trim();
    else if (note?.[1].toLowerCase() === 'device') info.part ??= note[2].trim();
    else if (note?.[1].toLowerCase() === 'created time') info.built = note[2].trim();
    else if (note) info.notes.push(`Built with ${note[2].trim()}.`);
    if (/^00000110[01]{56}$/.test(line)) { info.idcode = parseInt(line.slice(32), 2) >>> 0; break; }
  }
  return info;
}

function latticeBit(b: Uint8Array): ImageInfo | null {
  let at = b[0] === 0x4c && b[1] === 0x53 && b[2] === 0x43 && b[3] === 0x43 ? 4 : 0;      // "LSCC"
  if (b[at] !== 0xff || b[at + 1] !== 0x00) return null;
  const end = b.indexOf(0xff, at + 2);
  const text = latin(b, at + 2, end < 0 ? b.length : end);
  if (!/Lattice|Part:|Project|Trellis/i.test(text)) return null;
  const info: ImageInfo = { format: 'Lattice .bit', notes: [] };
  for (const line of text.split('\0')) {
    const note = line.match(/^(Part|Date|Design name):\s*(.+)$/i);
    if (note?.[1].toLowerCase() === 'part') info.part = note[2].trim();
    else if (note?.[1].toLowerCase() === 'date') info.built = note[2].trim();
    else if (note) info.design = note[2].trim();
  }
  for (at = Math.max(end, 0); at + 8 <= Math.min(b.length, end + 400); at += 1) {
    if (b[at] === 0xe2 && b[at + 1] === 0 && b[at + 2] === 0 && b[at + 3] === 0) { info.idcode = u32(b, at + 4); break; }     // VERIFY_ID
  }
  return info;
}

/** `name` only helps to tell formats without a header apart; the content decides. */
export function readImage(bytes: Uint8Array, name = ''): ImageInfo {
  const start = latin(bytes, 0, 200);
  if (/^\s*:[0-9a-f]{10}/i.test(start)) {
    const flash = fromIntelHex(new TextDecoder('latin1').decode(bytes));
    const inside = readImage(flash);
    const info = { ...inside, format: `Flash image .mcs (${inside.format})` };
    if (/not recognised/.test(inside.format)) info.format = 'Intel HEX, content not recognised';
    return info;
  }
  const bit = xilinxBit(bytes) ?? latticeBit(bytes);
  if (bit) return bit;
  if (/^[\s01/]/.test(start)) { const fs = gowinFs(new TextDecoder('latin1').decode(bytes)); if (fs) return fs; }
  const raw: ImageInfo = { format: 'Xilinx configuration data', notes: [] };
  if (xilinxPackets(bytes, raw)) return raw;
  return { format: 'not recognised', notes: [`This page reads Xilinx, Lattice ECP5 and Gowin images${/\.(rbf|sof|pof|svf|jed)$/i.test(name) ? '; this kind of file has no part name it can read' : ''}.`] };
}

export interface Fit { fits: boolean | null; text: string }
/** Whether the image was built for a chip that JTAG found. The top four bits of an IDCODE are the chip's revision. */
export function compareWithChip(info: ImageInfo, found: Array<{ idcode?: string; model?: string }>): Fit {
  const ids = found.map(device => Number(device.idcode)).filter(id => Number.isFinite(id) && id > 0);
  if (!ids.length) return { fits: null, text: 'Not compared: scan the board in step 1.' };
  const names = found.map(device => device.model || device.idcode).join(', ');
  if (info.idcode !== undefined) {
    const same = ids.some(id => ((id ^ info.idcode!) & 0x0fffffff) === 0);
    return same ? { fits: true, text: `Built for the chip found (${names}).` }
      : { fits: false, text: `Built for another chip: the image wants IDCODE ${hex(info.idcode)}, the board has ${ids.map(hex).join(', ')} (${names}).` };
  }
  return { fits: null, text: info.part ? `The image names ${info.part}, the board has ${names}. It carries no IDCODE to compare.` : 'The image carries nothing to compare with the chip.' };
}
