/**
 * Working phases shown to a person, over the lifecycle's twelve states.
 *
 * A task's record still stores the exact lifecycle state, and only the lifecycle
 * decides which moves are allowed. This grouping is presentation: it lets the task
 * page show five stages a person recognises instead of twelve equal chips. A test
 * asserts that every lifecycle state belongs to exactly one group, in order.
 *
 * Pure data with no imports, so client components can use it.
 */
export interface PhaseGroup {
  id: string;
  title: string;
  states: readonly string[];
}

export const PHASE_GROUPS: readonly PhaseGroup[] = [
  { id: 'understand', title: 'Understand', states: ['requirement', 'load-context', 'investigate', 'plan'] },
  { id: 'develop', title: 'Develop', states: ['implement'] },
  { id: 'verify', title: 'Verify', states: ['verify'] },
  { id: 'review', title: 'Review', states: ['review', 'evaluate', 'human-approval'] },
  // Not "Done": a task's done-ness is its own status, set by the person. These states
  // still have work in them (a pull request, a handoff, feedback).
  { id: 'deliver', title: 'Deliver', states: ['pull-request', 'handoff', 'feedback'] },
];

export function groupIndexOf(state: string): number {
  return PHASE_GROUPS.findIndex(group => group.states.includes(state));
}

export function groupOf(state: string): PhaseGroup | undefined {
  return PHASE_GROUPS[groupIndexOf(state)];
}
