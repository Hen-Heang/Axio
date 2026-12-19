import { NextResponse } from 'next/server';
import { isIdentifier } from '@ax-harness/core';
import { checkProjectRoot } from '@/lib/server/roots';
import { applyRestore, listTurns, planRestore, storageUsage, turnDiff, type Turn } from '@/lib/server/checkpoints';
import { jsonBody, refused, store } from '@/lib/server/context';
import { personalOnly } from '@/lib/server/personal';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

const WORK_REFUSED = { error: 'Checkpoints belong to Personal projects.', code: 'other-mode' } as const;
const TURN = /^[0-9a-f]{16}$/;

/** The Personal project the request names, with its root checked again, or the refusal. */
async function personalProject(request: Request, id: string) {
  const scope = await personalOnly(request);
  if (!scope.ok) return { response: NextResponse.json({ ...WORK_REFUSED, mode: 'personal' }, { status: 409 }) };
  if (!isIdentifier(id)) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  const project = await store().getProject(id);
  if (!project) return { response: NextResponse.json({ error: 'No such project.' }, { status: 404 }) };
  if (!scope.keep(id)) return { response: NextResponse.json({ ...WORK_REFUSED, mode: 'work' }, { status: 409 }) };
  const root = await checkProjectRoot(project.root, store().home);
  if (!root.ok) return { response: NextResponse.json({ error: 'The project folder is not available.' }, { status: 409 }) };
  return { project, root: root.root };
}

/** A turn worth showing: it edited files, or ran shell commands that may have. */
const shown = (turn: Turn) => turn.files.length > 0 || turn.shell;

const summary = (turn: Turn) => ({
  id: turn.id, number: turn.number, startedAt: turn.startedAt, endedAt: turn.endedAt, ended: turn.ended,
  state: turn.state, shell: turn.shell, branch: turn.branch,
  files: turn.files.map(file => ({ path: file.path, captured: file.before !== undefined && file.after !== undefined, ...(file.note ? { note: file.note } : {}) })),
});

/**
 * The project's AI turns (newest first) and the storage they use, or with `?turn=` one
 * turn's own diff (its before and after, whatever Git tracks). Reads only.
 */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const home = store().home;
  const turns = await listTurns(home, found.project.id);
  const wanted = new URL(request.url).searchParams.get('turn');
  if (wanted !== null) {
    const turn = wanted === 'latest' ? turns.findLast(shown) : TURN.test(wanted) ? turns.find(item => item.id === wanted) : undefined;
    if (!turn) return NextResponse.json({ turn: null, files: [] }, { headers: { 'cache-control': 'no-store' } });
    return NextResponse.json({ turn: summary(turn), files: await turnDiff(home, found.project.id, turn) }, { headers: { 'cache-control': 'no-store' } });
  }
  return NextResponse.json({
    turns: turns.filter(shown).reverse().slice(0, 50).map(summary),
    usage: await storageUsage(home, found.project.id),
  }, { headers: { 'cache-control': 'no-store' } });
}

/**
 * `{op: 'preview', turn, direction}` returns the restore plan (changing nothing);
 * `{op: 'apply', turn, direction, digest}` applies exactly that plan, all or nothing.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const found = await personalProject(request, (await params).id);
  if ('response' in found) return found.response;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const { op, turn, direction, digest } = body.value as Record<string, unknown>;
  if (typeof turn !== 'string' || !TURN.test(turn)) return NextResponse.json({ error: 'No such checkpoint.' }, { status: 404 });
  if (direction !== 'undo' && direction !== 'redo') return NextResponse.json({ error: 'Choose undo or redo.' }, { status: 400 });
  const home = store().home;
  if (op === 'preview') {
    const plan = await planRestore(home, found.project.id, found.root, await listTurns(home, found.project.id), turn, direction);
    if (!plan) return NextResponse.json({ error: 'No such checkpoint.' }, { status: 404 });
    return NextResponse.json({ plan });
  }
  if (op === 'apply') {
    if (typeof digest !== 'string' || !/^[0-9a-f]{64}$/.test(digest)) return NextResponse.json({ error: 'Review the restore first.' }, { status: 400 });
    const result = await applyRestore(home, found.project.id, found.root, turn, direction, digest);
    if (!result.ok) return NextResponse.json({ error: result.error, ...(result.plan ? { plan: result.plan } : {}) }, { status: result.status });
    return NextResponse.json({ plan: result.plan });
  }
  return NextResponse.json({ error: 'Unknown operation.' }, { status: 400 });
}
