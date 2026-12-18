import { runProgram, type ProgramResult, type ProgramRunner } from '../execution/program.js';
import { GIT_ENV, gitArgv, type GitOperation } from './argv.js';

/**
 * The one way the harness talks to git.
 *
 * Every call goes through `gitArgv`, so what can be asked of git is exactly the
 * operation union and nothing a caller assembles. The runner is injectable so a test
 * can observe the vectors produced without a repository, but the default is the real
 * process boundary, which never involves a shell.
 */
export interface GitClient {
  root: string;
  run(operation: GitOperation, options?: { stdin?: string; timeoutSeconds?: number; maxOutputBytes?: number }): Promise<ProgramResult>;
}

export interface GitClientOptions {
  runner?: ProgramRunner;
  /** Per-call ceiling for local operations. Network operations get their own. */
  timeoutSeconds?: number;
  /**
   * Changes to the inherited environment, for operations that run the repository's own
   * hooks (commit): a value of `undefined` withholds a variable. The fixed git settings
   * below always win.
   */
  env?: NodeJS.ProcessEnv;
}

const NETWORK_OPS = new Set<GitOperation['op']>(['push', 'remote-branch']);

export function gitClient(root: string, options: GitClientOptions = {}): GitClient {
  const runner = options.runner ?? runProgram;
  const local = options.timeoutSeconds ?? 30;
  return {
    root,
    run(operation, call = {}) {
      const timeoutSeconds = call.timeoutSeconds ?? (NETWORK_OPS.has(operation.op) ? 120 : local);
      return runner('git', gitArgv(operation), {
        cwd: root,
        timeoutSeconds,
        env: { ...options.env, ...GIT_ENV },
        ...(call.stdin === undefined ? {} : { stdin: call.stdin }),
        ...(call.maxOutputBytes === undefined ? {} : { maxOutputBytes: call.maxOutputBytes }),
      });
    },
  };
}

/** The first line of a successful result, trimmed, or null. */
export function firstLine(result: ProgramResult): string | null {
  if (result.status !== 'succeeded') return null;
  const line = result.stdout.split(/\r?\n/, 1)[0]?.trim() ?? '';
  return line.length > 0 ? line : null;
}

/** NUL-separated entries, as `-z` output gives them. */
export function nulEntries(output: string): string[] {
  return output.split('\u0000').filter(entry => entry.length > 0);
}
