// The job history on disk: one JSON file per job, so that a crash while writing costs one job and not the history.
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { JobEvent, JobSummary } from '../shared/types.js';

export interface StoredJob extends JobSummary { events: JobEvent[] }

const NAME = /^[0-9a-f-]{36}\.json$/;
const EVENTS = 1000;               // the end of a long output says how it went

export class JobStore {
  constructor(private readonly directory: string, private readonly keep = 200) {}

  /** Jobs of earlier runs, oldest first. One that was running when the server ended did not finish under its eyes. */
  load(): StoredJob[] {
    if (!existsSync(this.directory)) return [];
    const jobs: StoredJob[] = [];
    for (const name of readdirSync(this.directory).filter(file => NAME.test(file))) {
      try {
        const job = JSON.parse(readFileSync(path.join(this.directory, name), 'utf8')) as StoredJob;
        if (typeof job.id !== 'string' || typeof job.createdAt !== 'string' || !Array.isArray(job.command) || !Array.isArray(job.events)) continue;
        if (job.status === 'running' || job.status === 'queued') {
          job.status = 'stopped';
          job.events.push({ type: 'error', data: 'The server ended while this job was running: its result is not known. Read the device back before you rely on it.', at: new Date().toISOString() });
        }
        jobs.push(job);
      } catch { /* a damaged file is left where it is */ }
    }
    jobs.sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    for (const old of jobs.splice(0, Math.max(0, jobs.length - this.keep))) rmSync(path.join(this.directory, `${old.id}.json`), { force: true });
    return jobs;
  }

  save(job: StoredJob): void {
    const { id, status, command, createdAt, startedAt, endedAt, exitCode, signal, events } = job;
    const file = path.join(this.directory, `${id}.json`);
    try {
      mkdirSync(this.directory, { recursive: true });
      writeFileSync(`${file}.tmp`, JSON.stringify({ id, status, command, createdAt, startedAt, endedAt, exitCode, signal, events: events.slice(-EVENTS) }));
      renameSync(`${file}.tmp`, file);
    } catch (error) { console.error(`Job history not written: ${(error as Error).message}`); }
  }
}
