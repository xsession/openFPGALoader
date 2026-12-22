import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { randomUUID } from 'node:crypto';
import { JobStore, type StoredJob } from '../server/jobStore';

const job = (minute: number, extra: Partial<StoredJob> = {}): StoredJob => ({
  id: randomUUID(), status: 'succeeded', command: ['openFPGALoader', '--detect'], exitCode: 0,
  createdAt: `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`, events: [{ type: 'stdout', data: 'done\n', at: '' }], ...extra
});

test('the history is there after a restart, and a job cut off says so', () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'ofl-')), 'jobs');
  assert.deepEqual(new JobStore(dir).load(), []);
  const store = new JobStore(dir);
  const [late, early] = [job(5), job(1, { status: 'running', exitCode: undefined })];
  store.save(late); store.save(early);
  const found = new JobStore(dir).load();
  assert.deepEqual(found.map(j => j.id), [early.id, late.id]);
  assert.equal(found[0].status, 'stopped');
  assert.match(found[0].events.at(-1)!.data, /result is not known/);
  assert.deepEqual(found[1], late);
});

test('old jobs go, damaged and foreign files stay and do no harm', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ofl-'));
  const store = new JobStore(dir, 2);
  for (const minute of [1, 2, 3]) store.save(job(minute));
  writeFileSync(path.join(dir, `${randomUUID()}.json`), '{"id": 1');
  writeFileSync(path.join(dir, 'notes.txt'), 'mine');
  assert.equal(store.load().length, 2);
  assert.equal(readdirSync(dir).length, 4);
});

test('of a long output the end is kept', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'ofl-'));
  const store = new JobStore(dir);
  store.save(job(1, { events: Array.from({ length: 3000 }, (_, i) => ({ type: 'stdout' as const, data: String(i), at: '' })) }));
  const events = store.load()[0].events;
  assert.equal(events.length, 1000);
  assert.equal(events.at(-1)!.data, '2999');
});
