import type { MatchState } from './matching';

/**
 * The TRD page's one primary action, from where the work stands. Pure, so the rules are
 * tested apart from the page. The five everyday concepts map onto it:
 * SELECT (connect/confirm the repository), UNDERSTAND (requirements, feedback),
 * DEVELOP (open/resume the workspace), VERIFY (verify changes), REPORT (review summary).
 * Nothing here changes WE-ADP's official status.
 */

export const TRD_VIEWS = ['overview', 'workspace', 'verify', 'report'] as const;
export type TrdView = (typeof TRD_VIEWS)[number];
export const TRD_VIEW_LABEL: Record<TrdView, string> = { overview: 'Overview', workspace: 'Workspace', verify: 'Verify', report: 'Report' };

/** `?view=` values, including the names of the earlier tabs, so old links still land in the right place. */
const LEGACY_VIEW: Record<string, TrdView> = { requirements: 'overview', review: 'overview', ai: 'workspace', context: 'workspace', summary: 'report' };

export function viewFromParam(value: string | undefined | null): TrdView {
  if (!value) return 'overview';
  if ((TRD_VIEWS as readonly string[]).includes(value)) return value as TrdView;
  return LEGACY_VIEW[value] ?? 'overview';
}

export type NextActionId = 'loading' | 'evidence' | 'connect' | 'confirm' | 'requirements' | 'open' | 'resume' | 'feedback' | 'verify' | 'report';

export interface NextActionInput {
  /** The details are being loaded now. */
  loading: boolean;
  /** The requirement and criteria are loaded (or the TRD was imported by hand). */
  detailed: boolean;
  match: MatchState;
  criteria: number;
  taskExists: boolean;
  /** A review failure with items not addressed yet. */
  reviewFailed: boolean;
  /** How many criteria have a recorded result. */
  recorded: number;
  ready: boolean;
  /** WE-ADP says DONE, or the person archived it in Axio: do not suggest implementing it. */
  closed?: boolean;
}

export function nextAction(input: NextActionInput): { id: NextActionId; label: string; hint: string } {
  if (input.loading) return { id: 'loading', label: 'Loading details…', hint: 'Reading the requirement and review, read-only.' };
  if (input.closed) return { id: 'evidence', label: 'Review evidence', hint: 'Completed in WE-ADP or archived in Axio: compare it with the local evidence. Axio never changes the official status.' };
  if (input.match === 'suggested') return { id: 'confirm', label: 'Confirm repository', hint: 'Axio found a likely repository. Check it and confirm.' };
  if (input.match !== 'confirmed') return { id: 'connect', label: 'Connect repository', hint: 'Choose the local repository this TRD is developed in.' };
  if (!input.detailed || input.criteria === 0) return { id: 'requirements', label: 'Review requirements', hint: 'Read what is asked before starting.' };
  if (!input.taskExists) return { id: 'open', label: 'Open workspace', hint: 'Creates one task for this TRD in its repository. Starts nothing.' };
  if (input.reviewFailed) return { id: 'feedback', label: 'Review feedback', hint: 'The review failed. Read what to fix.' };
  if (input.recorded === 0) return { id: 'resume', label: 'Resume workspace', hint: 'Continue the conversation, terminals and changes.' };
  if (!input.ready) return { id: 'verify', label: 'Verify changes', hint: 'Record evidence for each acceptance criterion.' };
  return { id: 'report', label: 'Generate review summary', hint: 'Every criterion is verified. Draft the update.' };
}
