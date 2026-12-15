/*
 * Opt-in measurement of what task terminals cost the operating system
 * (`npm run measure:shells`), kept out of `npm run check`: it reports numbers rather
 * than asserting them, and it starts your real shell (PowerShell on Windows, $SHELL
 * elsewhere) through the same TerminalManager Axio uses, in a scratch folder.
 *
 * For 1 and then 4 terminals it adds up every process the terminals started
 * (the shell and, on Windows, OpenConsole and conhost), then prints 20,000 lines in
 * each and measures again. It also reports this Node process's own growth, which is
 * where each terminal's 512 KB of kept output lives. Nothing is typed into a shell
 * except the line-printing command below.
 */
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { WorkbenchStore } from '../lib/server/store';
import { TerminalManager } from '../lib/server/terminals';

if (process.env['AX_WORKBENCH_TEST'] === '1') {
  console.error('Unset AX_WORKBENCH_TEST: this measures your real shell, not the test fake.');
  process.exit(2);
}

interface Proc { pid: number; ppid: number; name: string; workingSet: number; private: number }

function processes(): { list: Proc[]; probe: number } {
  if (process.platform === 'win32') {
    const result = spawnSync('powershell.exe', [
      '-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId)`t$($_.ParentProcessId)`t$($_.Name)`t$($_.WorkingSetSize)`t$($_.PrivatePageCount)" }',
    ], { encoding: 'utf8', windowsHide: true, maxBuffer: 16 * 1024 * 1024 });
    const list = result.stdout.split(/\r?\n/).filter(Boolean).map(line => {
      const [pid, ppid, name, ws, priv] = line.split('\t');
      return { pid: Number(pid), ppid: Number(ppid), name: name ?? '', workingSet: Number(ws), private: Number(priv) };
    });
    return { list, probe: result.pid ?? -1 };
  }
  const result = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,rss=,comm='], { encoding: 'utf8' });
  const list = result.stdout.split('\n').filter(Boolean).map(line => {
    const [pid, ppid, rss, ...name] = line.trim().split(/\s+/);
    // ps reports resident memory only; private bytes are not available here.
    return { pid: Number(pid), ppid: Number(ppid), name: name.join(' '), workingSet: Number(rss) * 1024, private: NaN };
  });
  return { list, probe: result.pid ?? -1 };
}

/**
 * Everything descending from this process, without the probe that listed them and
 * without esbuild, which tsx (the loader running this script) starts for itself.
 */
function descendants(): Proc[] {
  const { list, probe } = processes();
  const children = new Map<number, Proc[]>();
  for (const item of list) children.set(item.ppid, [...(children.get(item.ppid) ?? []), item]);
  const found: Proc[] = [];
  const walk = (pid: number) => {
    for (const child of children.get(pid) ?? []) {
      if (child.pid === probe || /^esbuild(\.exe)?$/i.test(child.name)) continue;
      found.push(child);
      walk(child.pid);
    }
  };
  walk(process.pid);
  return found;
}

const mb = (bytes: number) => (Number.isFinite(bytes) ? (bytes / 1024 / 1024).toFixed(1) : 'n/a');
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

interface Row { label: string; processes: number; workingSet: number; private: number; nodeRss: number; nodeHeap: number }
const rows: Row[] = [];
let nodeBase = { rss: 0, heap: 0 };

function record(label: string) {
  global.gc?.();
  const found = descendants();
  const memory = process.memoryUsage();
  rows.push({
    label,
    processes: found.length,
    workingSet: found.reduce((sum, item) => sum + item.workingSet, 0),
    private: found.reduce((sum, item) => sum + item.private, 0),
    nodeRss: memory.rss - nodeBase.rss,
    nodeHeap: memory.heapUsed - nodeBase.heap,
  });
  return found;
}

const base = await realpath(await mkdtemp(join(tmpdir(), 'ax-shell-memory-')));
const repo = join(base, 'repo');
await mkdir(repo);
await writeFile(join(repo, 'README.md'), '# scratch\n');
const store = new WorkbenchStore(join(base, 'home'));
const project = await store.addProject({ root: repo, name: 'Memory' });
if (!project.ok) throw new Error('could not register the scratch project');
const task = await store.createTask({ projectId: project.value.id, title: 'Measure terminals' });
if (!task.ok) throw new Error('could not create the scratch task');
const taskId = task.value.id;

const manager = new TerminalManager(store);
const output = new Map<string, number>();
const feed = manager.subscribeTask(taskId, event => {
  if (event.type === 'data') output.set(event.id, (output.get(event.id) ?? 0) + event.data.length);
});

async function open(): Promise<string> {
  const created = await manager.create(taskId, { cols: 120, rows: 30 });
  if (!created.ok) throw new Error(`could not open a terminal: ${created.error}`);
  // Wait for the shell to draw its prompt and settle.
  const started = Date.now();
  while ((output.get(created.value.id) ?? 0) < 20 && Date.now() - started < 15_000) await wait(100);
  await wait(2_000);
  return created.value.id;
}

async function flood(id: string) {
  const command = process.platform === 'win32'
    ? '1..20000 | ForEach-Object { "line $_ of the output used to measure terminal memory" }\r'
    : 'i=1; while [ $i -le 20000 ]; do echo "line $i of the output used to measure terminal memory"; i=$((i+1)); done\r';
  const before = output.get(id) ?? 0;
  const written = manager.write(id, command);
  if (!written.ok) throw new Error(`could not write to the terminal: ${written.error}`);
  // Done when the output has stopped growing for two seconds.
  let last = -1;
  while ((output.get(id) ?? 0) !== last || (output.get(id) ?? 0) - before < 100_000) {
    last = output.get(id) ?? 0;
    await wait(2_000);
  }
}

try {
  await wait(500);
  global.gc?.();
  const memory = process.memoryUsage();
  nodeBase = { rss: memory.rss, heap: memory.heapUsed };
  record('No terminal');
  const first = await open();
  const one = record('1 terminal, idle');
  const ids = [first, await open(), await open(), await open()];
  record('4 terminals, idle');
  await flood(first);
  record('4 terminals, one printed 20,000 lines');
  for (const id of ids.slice(1)) await flood(id);
  const four = record('4 terminals, each printed 20,000 lines');

  manager.closeAll();
  feed.unsubscribe();
  await wait(3_000);
  const after = record('After closing all');

  console.log(`\nTask terminal memory (${process.platform}, Node ${process.version}, ${new Date().toISOString().slice(0, 10)})`);
  console.log('Processes: every process the terminals started, summed. Node: growth of this process since the start.');
  console.log('| Scenario | Processes | Working set (MB) | Private (MB) | Node RSS +MB | Node heap +MB |');
  console.log('|---|---:|---:|---:|---:|---:|');
  for (const row of rows) {
    console.log(`| ${row.label} | ${row.processes} | ${mb(row.workingSet)} | ${mb(row.private)} | ${mb(row.nodeRss)} | ${mb(row.nodeHeap)} |`);
  }
  console.log('\nProcesses behind one idle terminal:');
  for (const item of one) console.log(`  ${item.name}  working set ${mb(item.workingSet)} MB, private ${mb(item.private)} MB`);
  console.log(`\nProcesses with 4 terminals after output: ${[...new Set(four.map(item => item.name))].join(', ')}`);
  console.log(after.length === 0 ? 'After closing: no process left.' : `After closing: ${after.length} process(es) left: ${after.map(item => item.name).join(', ')}`);
} finally {
  manager.closeAll();
  await wait(1_000);
  await rm(base, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
