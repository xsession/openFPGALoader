// Path fields keep a way to browse, and the file dialogs fit what the field asks for.
//   npm test   (tsx --test tests/*.test.ts)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { browseCommand } from '../server/browse';

const gui = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(gui, 'src', 'App.tsx'), 'utf8');
const server = readFileSync(path.join(gui, 'server', 'index.ts'), 'utf8');
const all = () => true;

test('Linux asks zenity, else kdialog; Save asks for a file to write', () => {
  assert.deepEqual(browseCommand({}, 'linux', all), { executable: 'zenity', args: ['--file-selection', '--title=Select file'] });
  const save = browseCommand({ save: true, name: '/tmp/flash.bin' }, 'linux', all)!;
  assert.ok(save.args.includes('--save') && save.args.includes('--confirm-overwrite') && save.args.includes('--filename=/tmp/flash.bin'));
  const kde = browseCommand({ save: true, name: '/tmp/flash.bin' }, 'linux', exe => exe === 'kdialog')!;
  assert.deepEqual(kde.args.slice(0, 2), ['--getsavefilename', '/tmp/flash.bin']);
  assert.equal(browseCommand({}, 'linux', () => false), null);
});

test('Windows and macOS: Open or Save dialogs, and a typed name cannot break out of the script', () => {
  const open = browseCommand({}, 'win32', all)!.args.at(-1)!;
  assert.match(open, /OpenFileDialog/);
  const save = browseCommand({ save: true, name: "C:\\it's\\dump.bin" }, 'win32', all)!.args.at(-1)!;
  assert.match(save, /SaveFileDialog/);
  assert.match(save, /FileName = 'C:\\it''s\\dump.bin'/);
  assert.match(browseCommand({ save: true, name: '/x/a"b.bin' }, 'darwin', all)!.args[1], /choose file name .* default name "a\\"b\.bin"/);
});

test('every path field in the page can be browsed', () => {
  // FileInput fields carry Browse and Upload; any other field labelled as a file, firmware, bitstream, folder or
  // executable must have a browseFile() button right after it.
  const bare: string[] = [];
  for (const match of app.matchAll(/<TextField\s+label="([^"]+)"/g)) {
    if (!/(file|firmware|bitstream|folder|directory|executable|path)$/i.test(match[1])) continue;
    if (!app.slice(match.index!, match.index! + 900).includes('browseFile(')) bare.push(match[1]);
  }
  assert.deepEqual(bare, [], `path fields without Browse: ${bare.join(', ')}`);
  assert.ok((app.match(/FileInput\(\{/g) ?? []).length >= 6, 'the scan no longer sees the FileInput fields');
  assert.match(app, /className="button ghost file-button"[^>]*onClick=\{\(\) => browseFile\(target\)\}/, 'FileInput lost its Browse button');
});

test('Read flash asks where to write: the page sends save, the server passes it on', () => {
  assert.match(app, /save = target === 'bitstream' && form\.programMode === 'dump-flash'/);
  assert.match(app, /'\/api\/browse', \{\s*method: 'POST', headers: \{ 'Content-Type': 'application\/json' \}, body: JSON\.stringify\(\{ save, name: current \}\)/);
  assert.match(server, /browseCommand\(\{ save, name:/);
});
