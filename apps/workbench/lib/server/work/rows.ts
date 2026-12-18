import type { WorkbenchProject } from '@ax-harness/core';
import type { TrdRow } from '@/lib/work/view';
import { relatedDocuments } from '@/lib/work/documents';
import { localActivity, repositoryState } from '@/lib/work/view';
import { repositoryLabel, type MatchResult } from '@/lib/work/matching';
import { nextAction } from '@/lib/work/next-action';
import { recordReadiness, recordReview, unresolvedReview } from './service';
import type { WorkRecord } from './work-store';

/**
 * One My TRDs row. `taskProjects` maps existing task ids to their project, so a row resumes
 * its workspace in one click only when that task really exists in the TRD's repository.
 */
export function trdRow(record: WorkRecord, projects: ReadonlyMap<string, WorkbenchProject>, match?: MatchResult, taskProjects?: ReadonlyMap<string, string>): TrdRow {
  const best = match?.candidates[0];
  const remote = record.remote;
  const status = recordReadiness(record);
  const review = recordReview(record);
  const taskId = record.local.taskId;
  const workspace = taskId && record.local.projectId && taskProjects?.get(taskId) === record.local.projectId ? taskId : null;
  const done = remote?.status?.toUpperCase() === 'DONE';
  const next = match && !done ? nextAction({
    loading: false,
    detailed: record.detailed || record.provider === 'manual',
    match: match.state,
    criteria: status.total,
    taskExists: workspace !== null,
    reviewFailed: review.state === 'failed' && unresolvedReview(record) > 0,
    recorded: Object.keys(record.local.results).length,
    ready: status.ready,
  }) : null;
  return {
    key: record.key,
    externalId: record.externalId,
    title: remote?.title ?? record.externalId,
    provider: record.provider,
    documents: relatedDocuments(remote).map(document => document.id),
    externalProject: remote?.externalProjectName ?? remote?.repository ?? remote?.externalProjectId ?? null,
    localProject: record.local.projectId ? projects.get(record.local.projectId)?.name ?? null : null,
    status: remote?.status ?? null,
    revisionRound: remote?.revisionRound ?? null,
    dueDate: remote?.dueDate ?? null,
    updatedAt: remote?.updatedAt ?? null,
    lastSyncedAt: record.lastSyncedAt,
    missing: record.missingSince !== null,
    requirementsChanged: record.requirementsChangedAt !== null,
    taskId: record.local.taskId,
    workspace,
    next: next && !record.local.archivedAt ? { id: next.id, label: next.label } : null,
    archived: !!record.local.archivedAt,
    verified: status.verified,
    total: status.total,
    failed: status.counts.failed,
    blocked: status.counts.blocked,
    reviewOpen: unresolvedReview(record),
    review: review.state,
    reviewReason: review.reason,
    local: localActivity({
      total: status.total, verified: status.verified, failed: status.counts.failed, blocked: status.counts.blocked,
      reverify: status.counts['needs-reverify'], recorded: Object.keys(record.local.results).length,
      taskId: record.local.taskId, notes: record.local.notes.trim().length > 0,
    }),
    ...(match ? { repository: { state: repositoryState(match.state), name: best ? repositoryLabel(best.candidate.name, best.candidate.buildName) : null, module: best?.module ?? null, root: best?.candidate.root ?? null } } : {}),
  };
}
