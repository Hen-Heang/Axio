import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { parseArgs } from '../src/args.js';
import { COMMAND_HELP, COMMANDS, generalHelp } from '../src/help.js';
import { invocation } from '../src/invocation.js';
import { bufferIo, EXIT, tolerateClosedPipes } from '../src/io.js';
import { run } from '../src/run.js';
import { CLI_VERSION } from '../src/version.js';

/**
 * The dispatcher decides what is a usage error and what is a failure, which is the
 * part of a CLI people notice only when it is wrong: a mistyped flag that quietly
 * prints a plan reads exactly like a gate that passed.
 */

test('the version comes from the package manifest, not a second copy of it', async () => {
  assert.match(CLI_VERSION, /^\d+\.\d+\.\d+/);
  const io = bufferIo();
  assert.equal(await run(['--version'], io), EXIT.ok);
  assert.equal(io.stdout().trim(), CLI_VERSION);
});

test('help lists every dispatchable command', async () => {
  const io = bufferIo();
  assert.equal(await run(['--help'], io), EXIT.ok);
  for (const command of COMMANDS) {
    assert.match(io.stdout(), new RegExp(`\\n  ${command}\\s`), `${command} is missing from help`);
  }
  // A command that can be dispatched but never described is a documentation gap
  // the help text cannot show, so it is asserted here instead.
  assert.deepEqual([...COMMANDS].sort(), Object.keys(COMMAND_HELP).sort());
  assert.ok(generalHelp().length > 0);
});

test('an unknown command is a usage error, written to stderr', async () => {
  const io = bufferIo();
  assert.equal(await run(['nope'], io), EXIT.usage);
  assert.match(io.stderr(), /Unknown command "nope"/);
  assert.equal(io.stdout(), '');
});

test('an unknown option is refused rather than ignored', async () => {
  const io = bufferIo();
  assert.equal(await run(['quality', '--excute'], io), EXIT.usage);
  assert.match(io.stderr(), /Unknown option --excute/);
  assert.match(io.stderr(), /Usage: ax quality/, 'the error should show the command it belongs to');
});

test('per-command help short-circuits the command', async () => {
  for (const command of COMMANDS) {
    const io = bufferIo();
    assert.equal(await run([command, '--help'], io), EXIT.ok);
    assert.match(io.stdout(), new RegExp(`Usage: ax ${command}`));
  }
});

test('argument parsing accepts both spellings of a value flag and rejects the rest', () => {
  const spec = { booleans: ['--write'], values: ['--profile'], maxPositionals: 1 } as const;

  const spaced = parseArgs(['--profile', 'nextjs-react', '--write', '.'], spec);
  assert.equal(spaced.ok, true);
  assert.equal(spaced.ok && spaced.args.value('--profile'), 'nextjs-react');
  assert.equal(spaced.ok && spaced.args.has('--write'), true);
  assert.deepEqual(spaced.ok ? [...spaced.args.positionals] : [], ['.']);

  const inline = parseArgs(['--profile=nextjs-react'], spec);
  assert.equal(inline.ok && inline.args.value('--profile'), 'nextjs-react');

  assert.equal(parseArgs(['--profile'], spec).ok, false, 'a value flag with no value is an error');
  assert.equal(parseArgs(['--profile', '--write'], spec).ok, false, 'a flag is not a value');
  assert.equal(parseArgs(['--write=yes'], spec).ok, false, 'a boolean flag takes no value');
  assert.equal(parseArgs(['a', 'b'], spec).ok, false, 'too many positionals');
  assert.equal(parseArgs(['--unknown'], spec).ok, false);
});

test('the CLI advises the spelling it was actually invoked with', () => {
  assert.equal(invocation({ npm_lifecycle_event: 'ax' }), 'npm run ax --');
  assert.equal(invocation({}), 'ax');
  assert.equal(invocation({ npm_lifecycle_event: 'test' }), 'ax');
});

test('a consumer closing the pipe is not reported as a crash', () => {
  const failures: string[] = [];
  const exits: number[] = [];
  const stream = new EventEmitter() as unknown as NodeJS.WriteStream;

  tolerateClosedPipes([stream], code => void exits.push(code));

  const epipe = Object.assign(new Error('write EPIPE'), { code: 'EPIPE' });
  stream.emit('error', epipe);
  assert.deepEqual(exits, [EXIT.ok], 'head closing its input is not a failure of ax');

  // Anything else is a real error and must not be swallowed into a clean exit.
  try {
    stream.emit('error', Object.assign(new Error('disk full'), { code: 'ENOSPC' }));
  } catch (error) {
    failures.push((error as Error).message);
  }
  assert.deepEqual(failures, ['disk full']);
  assert.deepEqual(exits, [EXIT.ok], 'and it does not exit successfully either');
});

test('a value may begin with a dash, but a flag is never taken as a value', () => {
  const spec = { booleans: ['--execute'], values: ['--body', '--message'], maxPositionals: 0 };
  const body = parseArgs(['--body', '- added upload\n- fixed a bug'], spec);
  assert.ok(body.ok);
  if (body.ok) assert.equal(body.args.value('--body'), '- added upload\n- fixed a bug');

  const negative = parseArgs(['--message', '-1 is a number here, not an option'], spec);
  assert.ok(negative.ok);

  for (const argv of [['--body', '--execute'], ['--body', '--excute'], ['--message', '-x'], ['--body', '-h']]) {
    const parsed = parseArgs(argv, spec);
    assert.equal(parsed.ok, false, argv.join(' '));
    if (!parsed.ok) assert.match(parsed.message, /needs a value/);
  }
  // Written inline, any value is taken as written.
  const inline = parseArgs(['--message=-x'], spec);
  assert.ok(inline.ok && inline.args.value('--message') === '-x');
});

test('a single-value flag given twice is a usage error, not a silent override', () => {
  const parsed = parseArgs(['--message', 'a', '--message', 'b'], { values: ['--message'], maxPositionals: 0 });
  assert.equal(parsed.ok, false);
});
