import { resolve } from 'node:path';

/*
 * Takes turns on one file at a time. On Windows a rename onto a record fails with
 * EPERM for as long as any handle has that record open, and the workbench's own reads
 * (a page load, the stream route, the palette) were the usual holders: measured with two
 * busy readers, a rename failed up to 33 times in a row. Reads and the final rename of
 * a write of the same file therefore queue behind each other here, so the process never
 * collides with itself. Other processes (an antivirus scan, the search indexer) are
 * still covered by the retry in `replace-file.ts`.
 *
 * Each turn is short: a bounded read, or one rename. Different files never wait for
 * each other.
 */
export class FileGate {
  private readonly tails = new Map<string, Promise<void>>();

  constructor(private readonly platform: NodeJS.Platform = process.platform) {}

  /** Runs `work` once every earlier turn on the same file has finished. */
  async run<T>(file: string, work: () => Promise<T>): Promise<T> {
    const key = this.key(file);
    const previous = this.tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const turn = new Promise<void>(done => { release = done; });
    const tail = previous.then(() => turn);
    this.tails.set(key, tail);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (this.tails.get(key) === tail) this.tails.delete(key);
    }
  }

  /** Files currently waited on or in use; for tests. */
  get size(): number {
    return this.tails.size;
  }

  private key(file: string): string {
    const absolute = resolve(file);
    return this.platform === 'win32' || this.platform === 'darwin' ? absolute.toLowerCase() : absolute;
  }
}
