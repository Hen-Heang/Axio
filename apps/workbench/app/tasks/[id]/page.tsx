import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { compareToBaseline, getState, isFailurePath, nextPhases, phaseTitle, RESULT_OUTPUT_SCHEMA, workflow } from '@ax-harness/core';
import { TerminalPanel } from '@/components/terminal-panel';
import { SessionWorkspace } from '@/components/session-workspace';
import { providerStatus, templateSummaries } from '@/lib/server/workspace';
import { Denied } from '@/components/denied';
import { TaskContext, type LifecycleContext } from '@/components/task-context';
import { NextAction, TaskDetails } from '@/components/task-editor';
import { TaskChanges } from '@/components/task-changes';
import { ChangesModes } from '@/components/ai-changes';
import { GitCommitPanel } from '@/components/git-commit';
import { TestExplorer } from '@/components/test-explorer';
import { CodeSurface } from '@/components/code-surface';
import { ProjectFiles } from '@/components/project-files';
import { AttachCliRun, TaskVerification } from '@/components/task-verification';
import { PersonalVerifySummary } from '@/components/personal-verify';
import { TaskAcceptance } from '@/components/task-acceptance';
import { TaskHandoff } from '@/components/task-handoff';
import { EvidenceCards } from '@/components/evidence-cards';
import { decisionCards, needsReviewState } from '@/lib/decision-cards';
import { reviewState, visiblePath } from '@/lib/server/task-review';
import { evidenceCards } from '@/lib/evidence-cards';
import { sessionStatusLabel } from '@/lib/workspace-tree';
import { cn } from '@ax-harness/reference/lib/utils';
import { qualityPlanView } from '@/lib/server/quality-run';
import { CheckState } from '@/components/task-summary';
import { stackEvidence } from '@/lib/server/evidence';
import { pageAccess, sessions, store, work } from '@/lib/server/context';
import { OtherMode } from '@/components/other-mode';
import { pageFilter, pageOtherMode } from '@/lib/server/work/scope';
import Link from 'next/link';
import { recordReadiness, recordReview } from '@/lib/server/work/service';
import { contextSections } from '@/lib/work/context';
import { branchSituation } from '@/lib/work/branch';
import { officialStatusLabel, sourceLabel } from '@/lib/work/view';
import { reconcile } from '@/lib/work/reconcile';
import { RequirementText } from '@/components/work/requirement-text';
import { TrdReview } from '@/components/work/trd-review';
import { TrdSummary } from '@/components/work/trd-summary';
import { CriterionText, TrdVerify } from '@/components/work/trd-verify';
import { TrdContextPanel } from '@/components/work/trd-context';
import { TaskWorkspaceViews } from '@/components/workspace-views';
import { IdeaPlan } from '@/components/idea-plan';
import { WorktreeNotice } from '@/components/worktree-notice';
import { SidePanel } from '@/components/side-panel';
import { ProjectPreview } from '@/components/project-preview';
import { readPersonalSettings, suggestFolderName } from '@/lib/server/new-projects';
import { WorkspaceHeader } from '@/components/workspace-header';
import { RecordedOutput, ReviewSummary } from '@/components/workspace-summaries';
import { TrdChecksPanel, TrdTaskPanel, type DrawerCriterion } from '@/components/work/task-drawer';
import { DrawerIssues } from '@/components/work/drawer-issues';
import { resumeIssue, storedIssues, type CriterionState } from '@/lib/work/issues';
import { effectiveState, isResolved } from '@/lib/work/verification';
import { revisionSince } from '@/lib/work/revisions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Task' };

/** A short form of each branch problem, for the header; the full sentence is on demand. */
const BRANCH_SHORT: Record<string, string> = { base: 'base branch', 'other-task': 'another task’s branch', different: 'branch differs' };

/**
 * The task workspace, conversation first. One header names the task, its project, its
 * branch and its official status; four views (Agent, Terminal, Changes, Verify) share
 * it, chosen by the `view` query parameter; the requirement, the review and the task's
 * context sit in a details drawer. The view is read on the client, so switching it never
 * reloads this page or anything it started.
 */
export default async function TaskPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ session?: string | string[]; beside?: string | string[]; view?: string | string[]; start?: string | string[] }> }) {
  const access = await pageAccess();
  if (!access.ok) return <Denied reason={access.reason} />;

  const result = await store().getTask((await params).id);
  if (!result.ok) {
    if (result.error.code === 'not-found') notFound();
    return <Denied reason={result.error.message} />;
  }
  const task = result.value;
  const owner = await pageOtherMode(task.projectId);
  if (owner) return <OtherMode owner={owner} what="This task" />;
  const project = await store().getProject(task.projectId);
  const evidence = project ? await stackEvidence(project.root) : undefined;
  const plan = project ? await qualityPlanView(project, store().home) : null;
  const gates = plan?.ok ? plan.gates.filter(gate => gate.readiness === 'ready').map(gate => ({ stage: gate.stage, title: gate.title })) : [];

  // The lifecycle's straight path from the task's phase to Plan, and Plan's next move,
  // so a plan written early can be approved in one step. Each move is still checked by
  // the task route; this only lists them.
  const pathToPlan = (from: string) => {
    const via: { id: string; title: string }[] = [];
    let at = from;
    while (at !== 'plan' && via.length < ids.length) {
      const next = getState(at)?.next[0];
      if (!next) return { via: [], forward: null };
      via.push({ id: next, title: phaseTitle(next) });
      at = next;
    }
    const forward = getState('plan')?.next[0];
    return { via: at === 'plan' ? via : [], forward: forward ? { id: forward, title: phaseTitle(forward) } : null };
  };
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

  // An idea (no project folder yet): its plan sits above the conversation, and approving
  // it walks the task to Implement once the folder exists.
  let ideaPlan = null;
  if (project?.idea) {
    const toImplement: string[] = [];
    let at = task.phase;
    while (at !== 'implement' && toImplement.length < ids.length) {
      const next = getState(at)?.next[0];
      if (!next) break;
      toImplement.push(next);
      at = next;
    }
    const newestSession = taskSessions[0];
    ideaPlan = {
      latestSession: newestSession ? {
        id: newestSession.id,
        finished: newestSession.turns.some(turn => turn.status === 'completed' && turn.kind === 'message'),
        running: newestSession.turns.some(turn => turn.status === 'running'),
      } : null,
      toImplement: at === 'implement' ? toImplement : [],
      projectsRoot: (await readPersonalSettings(store().home)).projectsRoot,
      suggestedFolder: suggestFolderName(project.name),
      claude: {
        usable: providers.claudeCode.available && providers.claudeCode.enabled,
        reason: !providers.claudeCode.available ? providers.claudeCode.reason ?? 'Claude Code was not found.' : !providers.claudeCode.enabled ? 'Claude Code is turned off in Settings.' : null,
      },
    };
  }

  // Split view: a second existing session beside this one, from any task of the same
  // mode (Work or Personal), never the other. It is loaded like the main one; a session
  // that no longer exists, or belongs to the other mode, is simply not shown.
  const { keep: sameMode } = await pageFilter();
  const { sessions: everySession } = await store().listSessions();
  const titleOf = new Map((await store().listTasks()).tasks.filter(item => sameMode(item.projectId)).map(item => [item.id, item.title]));
  const besideOptions = everySession
    .filter(item => item.id !== chosenId && titleOf.has(item.taskId))
    .slice(0, 30)
    .map(item => ({
      id: item.id,
      label: `${titleOf.get(item.taskId)} · ${item.provider === 'manual' ? 'Manual' : 'Claude Code'} · ${sessionStatusLabel(item)}`,
    }));
  const besideRequested = typeof query.beside === 'string' && query.beside !== chosenId ? query.beside : null;
  let besidePane = null;
  if (besideRequested) {
    const loaded = await manager.load(besideRequested);
    const owner = loaded.ok ? await store().getTask(loaded.value.taskId) : null;
    if (loaded.ok && owner?.ok && sameMode(owner.value.projectId)) {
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
  // reads Git once; the decision and the evidence both draw on it.
  const review = project ? await reviewState(store(), task.id, { display: true }) : null;
  const decisions = decisionCards({
    task,
    projectName: project?.name ?? task.projectId,
    forward: phaseOptions.filter(option => option.id !== task.phase && !option.failurePath),
    back: phaseOptions.filter(option => option.failurePath),
    sessions: taskSessions,
    toPlan: pathToPlan(task.phase),
    review: review?.ok && needsReviewState(task.phase) ? {
      decision: review.value.review.decision,
      blockers: review.value.acceptance.blockers,
      run: review.value.run.state === 'attached' ? { current: review.value.run.run.current } : review.value.run.state,
    } : null,
  });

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
    blockersShownElsewhere: false,
    handoffReady: task.phase === 'handoff' || state?.review.decision?.outcome === 'accepted',
  });
  const branch = state?.worktree?.branch ?? null;

  // Opened from a TRD: its number, source, official status, requirement and review.
  const trd = await work().recordForTask(task.id);
  // Personal: a task with no TRD in a project not marked as Work. Its Verify view leads
  // with the checks and keeps the formal review, acceptance and handoff under Advanced.
  const personal = !trd && Boolean(project) && !(await work().workProjects()).has(project!.id);
  // The unified Personal workspace: a registered (not idea) Personal project.
  const unified = personal && Boolean(project) && !project!.idea;
  const trdReview = trd ? recordReview(trd) : null;
  // Local checks of code that changed since stop counting (lib/work/verification.ts).
  const fingerprint = state?.worktree?.fingerprint ?? null;
  const trdReadiness = trd ? recordReadiness(trd, fingerprint) : null;
  const issues = trd ? storedIssues(trd.local.issues) : null;
  const currentIssue = issues ? resumeIssue(issues) : null;
  const trdCriteria = trd?.remote?.acceptanceCriteria ?? [];
  const since = trd ? revisionSince(trd) : {};
  const drawerCriteria: DrawerCriterion[] = trd ? trdCriteria
    .filter(criterion => !currentIssue || currentIssue.criteria.includes(criterion.id))
    .map(criterion => {
      const result = trd.local.results[criterion.id];
      return { criterion, state: effectiveState(result, criterion, since[criterion.id], fingerprint), verified: isResolved(result, criterion, since[criterion.id], fingerprint) };
    }) : [];
  // Every criterion's state for the issue editor, counted the same way as on the TRD page.
  const issueStates: Record<string, CriterionState> = trd ? Object.fromEntries(trdCriteria.map(criterion => {
    const result = trd.local.results[criterion.id];
    if (isResolved(result, criterion, since[criterion.id], fingerprint)) return [criterion.id, 'verified'];
    const state = effectiveState(result, criterion, since[criterion.id], fingerprint);
    return [criterion.id, state === 'failed' || state === 'blocked' || state === 'needs-reverify' ? state : 'unverified'];
  })) : {};
  // The current issue, prepared for a new conversation; the person can preview or leave it out.
  const focus = currentIssue ? {
    title: currentIssue.title,
    text: trdCriteria.filter(criterion => currentIssue.criteria.includes(criterion.id)).map(criterion => `- ${criterion.id}: ${criterion.text}`).join('\n'),
  } : null;
  const situation = trd ? branchSituation({ current: branch, expected: trd.remote?.branch ?? null, externalId: trd.externalId }) : null;
  const sections = trd && trdReview && trdReadiness
    ? contextSections({ record: trd, projectName: project?.name ?? null, branch, changed: state?.worktree ? changedFiles.length : null, review: trdReview, readiness: trdReadiness })
    : [];
  // The task's name once: a TRD task's title already starts with its number, shown above it.
  const title = trd && task.title.startsWith(trd.externalId) ? task.title.slice(trd.externalId.length).trim() || task.title : task.title;

  const header = (
    <WorkspaceHeader
      title={title}
      project={project ? { id: project.id, name: project.name } : null}
      trd={trd && trdReadiness ? {
        key: trd.key,
        externalId: trd.externalId,
        provider: trd.provider,
        officialStatus: officialStatusLabel(trd.provider, trd.remote?.status),
        originalUrl: trd.provider === 'we-adp' ? trd.remote?.originalUrl ?? null : null,
        verified: trdReadiness.verified,
        total: trdReadiness.total,
      } : null}
      branch={{ name: branch, warning: situation?.message ?? null, short: situation ? BRANCH_SHORT[situation.kind] ?? null : null }}
      taskStatus={task.status}
      personal={personal}
      unified={unified}
      terminals={project !== null}
    />
  );

  // Personal: Preview, Code and Changes beside the conversation (from 1024 px), each kept
  // mounted once opened so switching never restarts the app or reloads the diff.
  const sidePanel = personal && project && !project.idea ? (
    <SidePanel
      preview={<ProjectPreview projectId={project.id} autoStart fill />}
      code={<ProjectFiles taskId={task.id} />}
      changes={(
        // The same content as the Changes view (which remains below 1024 px): the changed
        // paths with the diff's empty state, Stage and commit, and the recorded run output.
        <ChangesModes
          projectId={project.id}
          git={(
            <div className="grid min-w-0 gap-4">
              <WorktreeNotice projectId={project.id} />
              <TaskChanges taskId={task.id} layout="main" />
              <GitCommitPanel projectId={project.id} projectName={project.name} root={project.root} />
              <RecordedOutput run={state?.run ?? null} />
            </div>
          )}
        />
      )}
    />
  ) : null;

  // Agent: the conversation, with a second session beside it when one is open and there is room.
  // Without room, a note says so rather than hiding the second session silently.
  const agent = (
    <div className="flex min-h-0 flex-1 flex-row">
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
    {besidePane && besideRequested ? (
      <p className="shrink-0 border-b bg-muted/40 px-4 py-1.5 text-xs text-muted-foreground @[64rem]:hidden">
        A session of <span className="font-medium text-foreground">{besidePane.task.title}</span> is open beside, but there is not room to show both here. Hide task details or widen the window, or{' '}
        <Link href={`/tasks/${besidePane.task.id}?session=${besideRequested}`} className="underline underline-offset-2 hover:text-foreground">open it on its own</Link>.
      </p>
    ) : null}
    <div className={cn('grid min-h-0 flex-1 grid-cols-1', besidePane && '@[64rem]:grid-cols-2 @[64rem]:divide-x')}>
      <div className="flex min-h-0 min-w-0 flex-col">
        {ideaPlan && project ? (
          <IdeaPlan
            key={`${ideaPlan.latestSession?.id ?? 'none'}:${ideaPlan.latestSession?.finished ? 1 : 0}`}
            taskId={task.id}
            projectId={project.id}
            projectName={project.name}
            {...ideaPlan}
          />
        ) : null}
        <SessionWorkspace
          task={task}
          sessions={taskSessions}
          templates={templates}
          providers={providers}
          initial={initial}
          resultSchema={RESULT_OUTPUT_SCHEMA}
          decisions={decisions}
          beside={besideProps}
          projectName={project?.name ?? task.projectId}
          focus={focus}
          work={Boolean(trd)}
          startImplement={query.start === 'implement' && !trd}
        />
      </div>
      {besidePane ? (
        <section aria-label="Session beside" className="hidden min-h-0 min-w-0 flex-col @[64rem]:flex">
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
      ) : null}
    </div>
    </div>
    {sidePanel}
    </div>
  );

  // Changes: changed paths and their diffs, or the project's files read-only, with the recorded run output.
  const changes = project ? (
    <div className="grid min-w-0 gap-6">
      {personal && project ? <WorktreeNotice projectId={project.id} /> : null}
      <CodeSurface key={task.id} changes={<TaskChanges taskId={task.id} layout="main" />} files={<ProjectFiles taskId={task.id} />} />
      {personal ? <GitCommitPanel projectId={project.id} projectName={project.name} root={project.root} /> : null}
      <RecordedOutput run={state?.run ?? null} />
    </div>
  ) : (
    <p className="text-sm text-muted-foreground">The task’s project is no longer registered, so there are no changes to inspect.</p>
  );

  const reviewFacts = {
    changed: state?.worktree ? changedFiles.length : null,
    baselineAt: state?.review.baseline?.capturedAt ?? null,
    run: state?.run ?? null,
    blockers: state ? state.acceptance.blockers.length : null,
    findings: state?.review.findings.filter(finding => finding.status === 'open').length ?? 0,
    handoffReady: task.phase === 'handoff' || state?.review.decision?.outcome === 'accepted',
  };

  // Verify, Personal: the checks with their latest results, what changed and the next step
  // first; review, acceptance and handoff stay available under Advanced, unchanged.
  // Only for Personal tasks: a Work TRD's Verify keeps its acceptance criteria and evidence.
  const personalVerify = personal && project && plan ? (
    <div className="mx-auto grid w-full max-w-4xl min-w-0 gap-6">
      <TaskVerification project={project} taskId={task.id} plan={plan} personal />
      <TestExplorer repositories={[{ id: project.id, name: project.name }]} />
      <PersonalVerifySummary
        changed={reviewFacts.changed}
        files={changedFiles.slice(0, 8).map(file => file.path)}
        run={state?.run.state === 'attached' ? { finalStatus: state.run.run.record.finalStatus ?? null, current: state.run.run.current } : { state: state?.run.state === 'unavailable' ? 'unavailable' : 'none' }}
        blockers={reviewFacts.blockers}
      />
      <details className="group rounded-lg border px-4 py-3" data-testid="verify-advanced">
        <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">Advanced: review, acceptance and handoff</summary>
        <div className="mt-4 grid gap-8">
          <ReviewSummary facts={reviewFacts} />
          <TaskAcceptance taskId={task.id} gates={gates} />
          <AttachCliRun taskId={task.id} />
          <TaskHandoff taskId={task.id} />
        </div>
      </details>
    </div>
  ) : null;

  // Verify: the acceptance checklist and its evidence, the declared checks, the handoff.
  const verify = personalVerify ?? (
    <div className="mx-auto grid w-full max-w-4xl min-w-0 gap-8">
      {trd && trdReadiness ? <TrdVerify record={trd} readiness={trdReadiness} worktree={fingerprint} issue={currentIssue ? { title: currentIssue.title, criteria: currentIssue.criteria } : null} /> : (
        <>
          <ReviewSummary facts={reviewFacts} />
          {project ? <TaskAcceptance taskId={task.id} gates={gates} /> : null}
        </>
      )}
      {project && plan ? <TaskVerification project={project} taskId={task.id} plan={plan} trd={trd ? { key: trd.key, criteria: trdCriteria.map(criterion => ({ id: criterion.id, text: criterion.expected ?? criterion.text })) } : null} /> : (
        <p className="text-sm text-muted-foreground">The task’s project is no longer registered, so its checks cannot be run here.</p>
      )}
      {trd ? (
        <details className="group rounded-lg border px-4 py-3">
          <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">Generate review summary</summary>
          <div className="mt-3"><TrdSummary record={trd} /></div>
        </details>
      ) : null}
      <TaskHandoff taskId={task.id} />
    </div>
  );

  // Details drawer: Overview (what the task is), Review (what reviewers said and the
  // evidence so far), Context (where it runs, the workflow, the record).
  const overview = (
    <TaskDetails task={task} phaseOptions={phaseOptions} next={false}>
      {trd ? (
        <TrdTaskPanel
          trd={trd}
          officialStatus={officialStatusLabel(trd.provider, trd.remote?.status)}
          issue={currentIssue}
          related={drawerCriteria}
          all={trdCriteria}
          verifyHref={`/tasks/${task.id}?view=verify`}
          trdHref={`/work/${trd.key}`}
          reconciled={trdReadiness && trdReview ? reconcile({ official: trd.remote?.status ?? null, verified: trdReadiness.verified, total: trdReadiness.total, review: trdReview.state, archived: !!trd.local.archivedAt }) : null}
        />
      ) : null}
      {trd && trdCriteria.length ? (
        <details className="group mt-4 border-t pt-3" data-testid="drawer-issues" open={!currentIssue}>
          <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">
            {currentIssue ? 'Issues' : 'Group criteria into issues'} <span className="font-normal text-muted-foreground">· optional, local only</span>
          </summary>
          <div className="mt-3"><DrawerIssues record={trd} states={issueStates} verifyHref={`/tasks/${task.id}?view=verify`} /></div>
        </details>
      ) : null}
      {trd ? null : (
        <div className="grid gap-5">
          {task.description ? (
            <p className="text-sm leading-relaxed whitespace-pre-wrap">{task.description}</p>
          ) : (
            <p className="text-sm text-muted-foreground">No description recorded. Add the requirement, scope and constraints with Edit task.</p>
          )}
          {task.acceptanceChecks.length ? (
            <section aria-label="Acceptance checks" className="grid gap-2">
              <h3 className="text-sm font-semibold">Acceptance checks</h3>
              <ul className="divide-y divide-border/60">
                {task.acceptanceChecks.map(check => (
                  <li key={check.id} className="flex items-start justify-between gap-3 py-2">
                    <span className="min-w-0 text-sm">{check.text}</span>
                    <CheckState state={check.state} />
                  </li>
                ))}
              </ul>
              <p className="text-xs text-muted-foreground">Recorded by you. A state here is not evidence that a check ran.</p>
            </section>
          ) : null}
        </div>
      )}
    </TaskDetails>
  );
  const reviewPanel = trd ? (
    <TrdChecksPanel related={drawerCriteria} issue={currentIssue} verifyHref={`/tasks/${task.id}?view=verify`}>
      {trdReview ? <TrdReview record={trd} status={trdReview} /> : null}
      <EvidenceCards cards={evidenceList} />
    </TrdChecksPanel>
  ) : (
    <div className="grid gap-6">
      <EvidenceCards cards={evidenceList} />
    </div>
  );
  const contextPanel = (
    <div className="grid gap-6">
      <section aria-label="Workflow" className="grid gap-3">
        <p className="text-xs text-muted-foreground" data-testid="lifecycle">Lifecycle: <span className="font-medium text-foreground" data-testid="lifecycle-state">{phaseTitle(task.phase)}</span> · step {position + 1} of {ids.length}</p>
        <NextAction task={task} options={phaseOptions.filter(option => option.id !== task.phase)} compact />
      </section>
      {project && trd ? <p className="text-xs text-muted-foreground" data-testid="drawer-where"><span className="font-medium text-foreground">{project.name}</span> · {branch ?? 'branch unknown'} · {sourceLabel(trd.provider)} <span className="font-mono">{trd.externalId}</span></p> : null}
      {trd ? (
        <details className="group rounded-md border px-3 py-2" data-testid="drawer-context">
          <summary className="cursor-pointer text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring">Technical context for an assistant</summary>
          <div className="mt-3"><TrdContextPanel sections={sections} /></div>
        </details>
      ) : null}
      <TaskContext task={task} project={project} evidence={evidence} lifecycle={lifecycle} />
    </div>
  );

  return (
    <TaskWorkspaceViews
      unified={unified}
      header={header}
      agent={agent}
      changes={changes}
      verify={verify}
      terminal={project ? <TerminalPanel taskId={task.id} root={project.root} branch={branch} /> : null}
      panels={[
        // A TRD task (Work) reads as Task / Checks / Details; other tasks keep their tabs.
        // The ids stay the same either way, so stored choices and links still work.
        { id: 'overview', label: trd ? 'Task' : 'Overview', content: overview },
        { id: 'review', label: trd ? 'Checks' : 'Review', content: reviewPanel },
        { id: 'context', label: trd ? 'Details' : 'Context', content: contextPanel },
      ]}
    />
  );
}
