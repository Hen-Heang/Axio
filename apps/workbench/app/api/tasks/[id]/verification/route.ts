import { guardTask } from '@/lib/server/work/scope';
import { NextResponse } from 'next/server';
import { jsonBody, refused, store, storeError } from '@/lib/server/context';
import { isQualityRunId, readQualityRun } from '@/lib/server/verification';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const denied = refused(request);
  if (denied) return denied;
  const other = await guardTask(request, (await params).id);
  if (other) return other;
  const body = await jsonBody(request);
  if (!body.ok) return body.response;
  const runId = body.value.runId;
  if (!isQualityRunId(runId)) return NextResponse.json({ error: 'Enter the run ID printed by AX CLI.' }, { status: 400 });
  const records = store();
  const task = await records.getTask((await params).id);
  if (!task.ok) return storeError(task.error);
  const project = await records.getProject(task.value.projectId);
  const run = project && await readQualityRun(project.root, records.home, runId);
  if (!run) return NextResponse.json({ error: 'No readable CLI run with that ID in this project.' }, { status: 404 });
  try {
    await records.attachQualityLink(task.value.id, runId, run.digest);
  } catch {
    return NextResponse.json({ error: 'Could not save the verification attachment.' }, { status: 500 });
  }
  return NextResponse.json({ attached: true });
}
