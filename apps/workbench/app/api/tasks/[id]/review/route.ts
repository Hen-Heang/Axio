import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import {
  addFinding, isIdentifier, linkCheckEvidence, recordDecision, setBaseline, setFindingStatus,
} from '@ax-harness/core';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';
import { readWorktree, reviewState } from '@/lib/server/task-review';

export const dynamic = 'force-dynamic';

type Context = { params: Promise<{ id: string }> };

/** The review record and what acceptance currently depends on. */
export async function GET(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const state = await reviewState(store(), id, { display: true });
  if (!state.ok) return storeError(state.error);
  const { review, acceptance, run } = state.value;
  return NextResponse.json({ review, acceptance, runState: run.state }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * One review change per request, named by `action`. Only the fields each action
 * needs are read. Every change goes through core's pure review functions, so a
 * finding, an evidence link or a decision the contract refuses is never written.
 */
export async function POST(request: Request, { params }: Context) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const id = (await params).id;
  if (!isIdentifier(id)) return NextResponse.json({ error: 'No such task.' }, { status: 404 });
  const records = store();
  const now = () => new Date();
  const value = body.value;

  switch (value['action']) {
    case 'baseline': {
      const task = await records.getTask(id);
      if (!task.ok) return storeError(task.error);
      const project = await records.getProject(task.value.projectId);
      if (!project) return NextResponse.json({ error: 'The task’s project is no longer registered.' }, { status: 409 });
      const read = await readWorktree(project, records.home);
      if (!read.ok) return NextResponse.json({ error: 'The repository could not be read, so no baseline was recorded.' }, { status: 409 });
      const saved = await records.updateReview(id, review => setBaseline(review, read.snapshot, null, now()));
      return saved.ok ? NextResponse.json({ review: saved.value }) : storeError(saved.error);
    }
    case 'finding': {
      const task = await records.getTask(id);
      if (!task.ok) return storeError(task.error);
      const saved = await records.updateReview(id, review => addFinding(review, {
        path: value['path'], line: value['line'], severity: value['severity'], text: value['text'],
      }, now()));
      return saved.ok ? NextResponse.json({ review: saved.value }) : storeError(saved.error);
    }
    case 'finding-status': {
      const findingId = value['findingId'];
      const status = value['status'];
      if (typeof findingId !== 'string' || (status !== 'open' && status !== 'resolved')) {
        return NextResponse.json({ error: 'Name a finding and a status.' }, { status: 400 });
      }
      const saved = await records.updateReview(id, review => setFindingStatus(review, findingId, status, now()));
      return saved.ok ? NextResponse.json({ review: saved.value }) : storeError(saved.error);
    }
    case 'evidence': {
      const checkId = value['checkId'];
      const stage = value['stage'] ?? null;
      if (typeof checkId !== 'string' || (stage !== null && !isIdentifier(stage))) {
        return NextResponse.json({ error: 'Name a check and a gate.' }, { status: 400 });
      }
      const task = await records.getTask(id);
      if (!task.ok) return storeError(task.error);
      const saved = await records.updateReview(id, review => linkCheckEvidence(review, task.value, checkId, stage as string | null, now()));
      return saved.ok ? NextResponse.json({ review: saved.value }) : storeError(saved.error);
    }
    case 'decision': {
      // Acceptance is evaluated here, from the evidence as it is now. The browser's
      // view of it is never trusted.
      const state = await reviewState(records, id);
      if (!state.ok) return storeError(state.error);
      const { acceptance, run, worktree } = state.value;
      const evidence = {
        runId: run.state === 'attached' && run.run.current ? run.run.record.id : null,
        fingerprint: worktree?.fingerprint ?? null,
      };
      const saved = await records.updateReview(id, review => recordDecision(review, { outcome: value['outcome'], note: value['note'] }, acceptance, evidence, now()));
      if (!saved.ok) return storeError(saved.error);
      if (saved.value.decision?.outcome === 'accepted') {
        const done = await records.updateTask(id, { status: 'done' });
        if (!done.ok) return storeError(done.error);
      }
      return NextResponse.json({ review: saved.value });
    }
    default:
      return NextResponse.json({ error: 'Unknown review action.' }, { status: 400 });
  }
}
