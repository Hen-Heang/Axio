import { notFound } from 'next/navigation';
import { FolderGit2, GitBranch } from 'lucide-react';
import { TerminalPanel } from '@/components/terminal-panel';
import type { Metadata } from 'next';
import { compareToBaseline, getState, isFailurePath, nextPhases, phaseTitle, RESULT_OUTPUT_SCHEMA, workflow } from '@ax-harness/core';
import { SessionWorkspace } from '@/components/session-workspace';
import { providerStatus, templateSummaries } from '@/lib/server/workspace';
import { ContextToggle } from '@/components/context-toggle';
import { Denied } from '@/components/denied';
import { PageHeader } from '@/components/page';
import { PhaseStepper } from '@/components/phase-stepper';
import { TaskContext, type LifecycleContext } from '@/components/task-context';
import { TaskDetails } from '@/components/task-editor';
import { TaskChanges } from '@/components/task-changes';
import { CodeSurface } from '@/components/code-surface';
import { ProjectFiles } from '@/components/project-files';
import { TaskVerification } from '@/components/task-verification';
import { TaskAcceptance } from '@/components/task-acceptance';
import { TaskHandoff } from '@/components/task-handoff';
import { decisionCards, needsReviewState } from '@/lib/decision-cards';
import { reviewState, visiblePath } from '@/lib/server/task-review';
import { evidenceCards } from '@/lib/evidence-cards';
import { sessionStatusLabel } from '@/lib/workspace-tree';
import { cn } from '@ax-harness/reference/lib/utils';
import { qualityPlanView } from '@/lib/server/quality-run';
import { CheckState, checkTally, StatusBadge } from '@/components/task-summary';
import { formatWhen } from '@/lib/format';
import { stackEvidence } from '@/lib/server/evidence';
import { pageAccess, sessions, store } from '@/lib/server/context';
import { TaskWorkspaceViews, ViewSwitcher } from '@/components/workspace-views';
import { RecordedOutput, ReviewSummary } from '@/components/workspace-summaries';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Task' };

/**
 * The task workspace: one task, its project and its sessions, seen through three views
 * chosen by the `view` query parameter. Agent (the default) is the conversation with
 * the composer at its foot; Code is the changed files and their recorded diffs; Review
 * is the checks, acceptance and handoff. The engineering record not in the main surface
 * sits in a side panel that can be resized and put away. The view is read on the
 * client, so switching it never reloads this page or anything it started.
 */
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ session?: string | string[]; beside?: string | string[]; view?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const result = await store().getTask((await params).id);
  if (!result.ok) {
    if (result.error.code === 'not-found') notFound();
    return <Denied reason={result.error.message} />;
  }
  const task = result.value;
  const project = await store().getProject(task.projectId);
  const evidence = project ? await stackEvidence(project.root) : undefined;
  const plan = project ? await qualityPlanView(project, store().home) : null;
  const gates = plan?.ok ? plan.gates.filter(gate => gate.readiness === 'ready').map(gate => ({ stage: gate.stage, title: gate.title })) : [];

  const phaseOptions = [task.phase, ...nextPhases(task.phase)].map(id => ({
    id,
    title: phaseTitle(id),
    failurePath: isFailurePath(task.phase, id),
  }));
  const ids = workflow.states.map(state => state.id);
  const position = ids.indexOf(task.phase);
  const approvalAt = ids.indexOf('human-approval');
  const lifecycle: LifecycleContext = {
    title: phaseTitle(task.phase),
    description: getState(task.phase)?.description ?? '',
    approval: position < approvalAt ? 'ahead' : position === approvalAt ? 'current' : 'passed',
  };
  const context = <TaskContext task={task} project={project} evidence={evidence} lifecycle={lifecycle} />;

  // The AI session workspace: this task's sessions, newest first, with the chosen one loaded.
  const manager = sessions();
  const [{ sessions: taskSessions }, templates, providers] = await Promise.all([
    store().listSessions({ taskId: task.id }),
    templateSummaries(),
    providerStatus(),
  ]);
  const query = await searchParams;
  const requested = query.session;
  const chosenId = typeof requested === 'string' && taskSessions.some(item => item.id === requested) ? requested : taskSessions[0]?.id;
  let initial = null;
  if (chosenId) {
    const loaded = await manager.load(chosenId);
    if (loaded.ok) initial = { session: loaded.value, history: await manager.history(loaded.value), live: manager.isLive(chosenId) };
  }

  // Split view: a second existing session beside this one, from any task. It is loaded
  // like the main one; a session that no longer exists is simply not shown.
  const { sessions: everySession } = await store().listSessions();
  const titleOf = new Map((await store().listTasks()).tasks.map(item => [item.id, item.title]));
  const templateTitle = new Map(templates.map(template => [template.id, template.title]));
  const besideOptions = everySession
    .filter(item => item.id !== chosenId && titleOf.has(item.taskId))
    .slice(0, 30)
    .map(item => ({
      id: item.id,
      label: `${titleOf.get(item.taskId)} · ${item.template ? templateTitle.get(item.template.id) ?? item.template.id : item.provider === 'manual' ? 'Manual' : 'Claude Code'} · ${sessionStatusLabel(item)}`,
    }));
  const besideRequested = typeof query.beside === 'string' && query.beside !== chosenId ? query.beside : null;
  let besidePane = null;
  if (besideRequested) {
    const loaded = await manager.load(besideRequested);
    const owner = loaded.ok ? await store().getTask(loaded.value.taskId) : null;
    if (loaded.ok && owner?.ok) {
      besidePane = {
        task: owner.value,
        projectName: (await store().getProject(owner.value.projectId))?.name ?? owner.value.projectId,
        sessions: (await store().listSessions({ taskId: owner.value.id })).sessions,
        initial: { session: loaded.value, history: await manager.history(loaded.value), live: manager.isLive(besideRequested) },
      };
    }
  }
  const besideProps = {
    current: besidePane ? besideRequested : null,
    options: besideOptions,
    mainPath: `/tasks/${task.id}`,
    mainSession: chosenId ?? null,
  };

  // The review state: the attached run, the working tree, acceptance and findings. It
  // reads Git once; the decision cards and the evidence cards both draw on it.
  const review = project ? await reviewState(store(), task.id) : null;
  const decisions = decisionCards({
    task,
    projectName: project?.name ?? task.projectId,
    forward: phaseOptions.filter(option => option.id !== task.phase && !option.failurePath),
    back: phaseOptions.filter(option => option.failurePath),
    sessions: taskSessions,
    review: review?.ok && needsReviewState(task.phase) ? {
      decision: review.value.review.decision,
      blockers: review.value.acceptance.blockers,
      run: review.value.run.state === 'attached' ? { current: review.value.run.run.current } : review.value.run.state,
    } : null,
  });

  // The task's evidence, each card naming its source: Git and the run as observed,
  // the assistant's result as claims, findings and hand-marked checks as the person's.
  const state = review?.ok ? review.value : null;
  let changedFiles = state?.worktree ? state.worktree.files.filter(file => visiblePath(file.path)) : [];
  if (state?.worktree && state.review.baseline) {
    const comparison = compareToBaseline(state.review.baseline.snapshot, state.worktree);
    changedFiles = changedFiles.filter(file => comparison.files[file.path] !== 'unchanged-since-baseline');
  }
  const attached = state?.run.state === 'attached' ? state.run.run : null;
  const evidenceList = evidenceCards({
    projectName: project?.name ?? task.projectId,
    changes: state?.worktree ? {
      branch: state.worktree.branch,
      head: state.worktree.head,
      files: changedFiles.map(file => ({ path: file.path, kind: file.kind })),
      truncated: state.worktree.truncated,
      baselineAt: state.review.baseline?.capturedAt ?? null,
    } : null,
    run: attached ? {
      state: 'attached',
      id: attached.record.id,
      finalStatus: attached.record.finalStatus ?? null,
      finishedAt: attached.record.finishedAt ?? null,
      current: attached.current,
      startedInWorkbench: attached.startedInWorkbench,
      gates: attached.record.gates.map(gate => ({ stage: gate.stage, title: gate.title ?? gate.stage, outcome: gate.outcome, reason: gate.reason ?? null })),
    } : { state: state?.run.state === 'unavailable' ? 'unavailable' : 'none' },
    acceptance: state ? { checks: state.acceptance.checks, blockers: state.acceptance.blockers } : null,
    findings: state?.review.findings ?? [],
    sessions: taskSessions,
    blockersShownElsewhere: decisions.some(card => card.kind === 'acceptance'),
    handoffReady: task.phase === 'handoff' || state?.review.decision?.outcome === 'accepted',
  });

  const evidencePanel = (
    <div className="grid grid-cols-1 gap-6">
      {project && plan ? <TaskVerification project={project} taskId={task.id} plan={plan} /> : null}
      {project ? <TaskAcceptance taskId={task.id} gates={gates} /> : (
        <p className="text-sm text-muted-foreground">The task’s project is no longer registered, so its checks cannot be verified here.</p>
      )}
    </div>
  );
  const changesPanel = project ? <TaskChanges key={task.id} taskId={task.id} /> : (
    <p className="text-sm text-muted-foreground">The task’s project is no longer registered, so its changes cannot be read.</p>
  );
  const handoffPanel = <TaskHandoff taskId={task.id} />;
  const branch = state?.worktree?.branch ?? null;

  // The task's identity, the same in every view: which task, in which project, on which branch.
  const header = (
    <header className="grid grid-cols-1 gap-1">
      <h1 className="text-xl font-semibold tracking-tight break-words">{task.title}</h1>
      <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
        <span className="inline-flex items-center gap-1"><FolderGit2 className="size-3.5" aria-hidden /><span className="sr-only">Project </span>{project?.name ?? task.projectId}</span>
        {branch ? <span className="inline-flex items-center gap-1">· <GitBranch className="size-3.5" aria-hidden /><span className="sr-only">Branch </span><span className="font-mono">{branch}</span></span> : null}
        <span>· {checkTally(task)} ·</span>
        <span className="whitespace-nowrap">updated {formatWhen(task.updatedAt)}</span>
      </p>
    </header>
  );

  const agent = (
    // Two sessions sit side by side only when this column has room for both.
    <div className={cn('mx-auto grid w-full flex-1 grid-cols-1 content-start gap-6', besidePane ? 'max-w-3xl @[56rem]:max-w-none @[56rem]:grid-cols-2 @[56rem]:items-start' : 'max-w-3xl')}>
      <div className="grid min-w-0 grid-cols-1 content-start gap-6">
        <PhaseStepper state={task.phase} stateTitle={phaseTitle(task.phase)} position={position + 1} total={ids.length} />

        <TaskDetails task={task} phaseOptions={phaseOptions}>
          <div className="grid grid-cols-1 gap-6">
            {task.description ? (
              <p className="text-sm leading-relaxed whitespace-pre-wrap">{task.description}</p>
            ) : (
              <p className="text-sm text-muted-foreground">No description recorded. Add the requirement, scope and constraints with Edit task.</p>
            )}

            <section aria-labelledby="checks-heading" className="grid grid-cols-1 gap-2">
              <h2 id="checks-heading" className="text-sm font-semibold">Acceptance checks</h2>
              {task.acceptanceChecks.length === 0 ? (
                <p className="text-sm text-muted-foreground">No acceptance checks yet.</p>
              ) : (
                <ul className="divide-y rounded-lg border">
                  {task.acceptanceChecks.map(check => (
                    <li key={check.id} className="flex items-start justify-between gap-3 px-3 py-2">
                      <span className="min-w-0 text-sm">{check.text}</span>
                      <CheckState state={check.state} />
                    </li>
                  ))}
                </ul>
              )}
              <p className="text-xs text-muted-foreground">Recorded by you. A state here is not evidence that a check ran.</p>
            </section>
          </div>
        </TaskDetails>

        <SessionWorkspace
          task={task}
          sessions={taskSessions}
          templates={templates}
          providers={providers}
          initial={initial}
          resultSchema={RESULT_OUTPUT_SCHEMA}
          decisions={decisions}
          evidence={evidenceList}
          beside={besideProps}
          projectName={project?.name ?? task.projectId}
        />
      </div>
      {besidePane ? (
        <>
          <section aria-label="Session beside" className="hidden min-w-0 content-start rounded-lg border p-4 @[56rem]:sticky @[56rem]:top-0 @[56rem]:grid @[56rem]:max-h-dvh @[56rem]:overflow-y-auto">
            <SessionWorkspace
              key={besideRequested}
              pane="beside"
              task={besidePane.task}
              sessions={besidePane.sessions}
              templates={templates}
              providers={providers}
              initial={besidePane.initial}
              resultSchema={RESULT_OUTPUT_SCHEMA}
              beside={besideProps}
              projectName={besidePane.projectName}
              otherProject={besidePane.task.projectId !== task.projectId}
            />
          </section>
          <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground @[56rem]:hidden">
            A second session is open beside this one, but there is not room to show both here. Widen the window or hide the task panel, or{' '}
            <a href={`/tasks/${besidePane.task.id}?session=${besideRequested}`} className="font-medium text-foreground underline">open it on its own</a>.
          </p>
        </>
      ) : null}
      {/* The task's own terminals, under the conversation, across both columns when a session is beside. */}
      {project ? <TerminalPanel taskId={task.id} root={project.root} /> : null}
    </div>
  );

  // Code: the changed paths and their diffs, or the project's files read-only, with the recorded run output below.
  const code = project ? (
    <>
      <CodeSurface
        key={task.id}
        changes={<TaskChanges taskId={task.id} layout="main" />}
        files={<ProjectFiles taskId={task.id} />}
      />
      <RecordedOutput run={state?.run ?? null} />
    </>
  ) : (
    <p className="rounded-lg border border-dashed px-4 py-6 text-sm text-muted-foreground">The task’s project is no longer registered, so there are no changes to inspect.</p>
  );

  // Review: where the task stands, then the checks (run only after approving the exact plan), then the handoff.
  const reviewView = (
    <div className="grid grid-cols-1 gap-8">
      <ReviewSummary facts={{
        changed: state?.worktree ? changedFiles.length : null,
        baselineAt: state?.review.baseline?.capturedAt ?? null,
        run: state?.run ?? null,
        blockers: state ? state.acceptance.blockers.length : null,
        findings: state?.review.findings.filter(finding => finding.status === 'open').length ?? 0,
        handoffReady: task.phase === 'handoff' || state?.review.decision?.outcome === 'accepted',
      }} />
      {evidencePanel}
      {handoffPanel}
    </div>
  );

  return (
    <>
      <PageHeader
        crumbs={project ? [{ href: '/projects', label: 'Projects' }, { href: `/projects/${project.id}`, label: project.name }] : [{ href: '/tasks', label: 'Tasks' }]}
        current={task.title}
        actions={<><ViewSwitcher /><StatusBadge status={task.status} /><ContextToggle controls="task-panel" /></>}
      />
      <TaskWorkspaceViews
        header={header}
        agent={agent}
        code={code}
        review={reviewView}
        panels={{
          agent: [
            { id: 'context', label: 'Context', content: context },
            { id: 'changes', label: 'Changes', content: changesPanel },
            { id: 'evidence', label: 'Evidence', content: evidencePanel },
            { id: 'handoff', label: 'Handoff', content: handoffPanel },
          ],
          code: [
            { id: 'context', label: 'Context', content: context },
          ],
          review: [
            { id: 'changes', label: 'Changes', content: changesPanel },
            { id: 'context', label: 'Context', content: context },
          ],
        }}
      />
    </>
  );
}
