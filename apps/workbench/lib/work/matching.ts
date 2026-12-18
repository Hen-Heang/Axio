/**
 * Which local repository a TRD belongs to. Pure and deterministic: no AI, no network, no
 * filesystem. The server gathers the candidates (registered Work projects and repositories
 * discovered in the person's Work scan folders) and this module ranks them with plain
 * reasons. It never applies a match: a new match is only ever suggested, and the person
 * confirms it.
 *
 * Priority, strongest first:
 *   1. the person's confirmed mapping for this TRD (Confirmed, if still valid)
 *   2. a confirmed mapping for the same external project, with its module
 *   3. a confirmed mapping for the same external project
 *   4. the provider's repository matches the repository's remote
 *   5. the provider names a module the repository declares
 *   6. the provider's project or repository name matches the repository name or an alias
 *   7. a local branch names this TRD
 *   8. similar folder names (never enough alone: always Ambiguous, never Suggested)
 */

import { sanitizeRemote } from './remote';

export type MatchState = 'confirmed' | 'suggested' | 'ambiguous' | 'not-connected' | 'missing' | 'conflict';

export const MATCH_STATE_LABEL: Record<MatchState, string> = {
  confirmed: 'Connected',
  suggested: 'Suggested',
  ambiguous: 'Needs selection',
  'not-connected': 'Needs selection',
  missing: 'Missing',
  conflict: 'Needs attention',
};

export interface RepoCandidate {
  /** `project:<id>` for a registered project, `repo:<id>` for a discovered repository. */
  key: string;
  projectId: string | null;
  repositoryId: string | null;
  name: string;
  root: string;
  /** Sanitized remote identity (host/path), when known. */
  remote: string | null;
  /** Remote identity, or the normalized root when there is no remote. */
  identity: string;
  branch: string | null;
  branches: readonly string[];
  modules: readonly string[];
  aliases?: readonly string[];
  /** The build's own name (Gradle `rootProject.name`), shown beside the folder name. */
  buildName?: string | null;
  /** The folder is gone. */
  missing?: boolean;
}

export interface ConfirmedMapping {
  projectId: string;
  module: string | null;
  /** The identity recorded when it was confirmed; absent on mappings saved before identities. */
  identity?: string | null;
}

export interface MatchInput {
  externalId: string;
  /** What the provider says about where the work lives. */
  project: { id?: string | undefined; name?: string | undefined; repository?: string | undefined };
  /** The person's confirmed mapping for this TRD. */
  confirmed: ConfirmedMapping | null;
  /** The person's confirmed mapping for this TRD's external project. */
  projectMapping: ConfirmedMapping | null;
  /** Candidate keys the person turned down for this TRD. */
  rejected?: readonly string[];
  candidates: readonly RepoCandidate[];
}

export interface RankedCandidate {
  candidate: RepoCandidate;
  module: string | null;
  reasons: string[];
  rank: number;
}

export interface MatchResult {
  state: MatchState;
  /** The confirmed candidate (Confirmed, Conflict) or the best ones (Suggested, Ambiguous), at most three. */
  candidates: RankedCandidate[];
  /** Why the state is Missing or Conflict. */
  problem?: string;
}

const SIMILARITY_RANK = 8;

/** A repository as people know it: its folder name, and its build's name when that differs (olv · olv-root). */
export function repositoryLabel(name: string, buildName?: string | null): string {
  return buildName && normalizeName(buildName) !== normalizeName(name) ? `${name} · ${buildName}` : name;
}

/** Lower case with separators unified, for name comparisons. */
export function normalizeName(value: string): string {
  return value.trim().toLowerCase().replace(/\.git$/, '').replace(/[\s_.]+/g, '-');
}

function lastSegment(value: string): string {
  return normalizeName(value.split(/[\\/:]/).filter(Boolean).at(-1) ?? value);
}

function tokens(value: string): Set<string> {
  return new Set(normalizeName(value).split('-').filter(token => token.length >= 2));
}

/** Folder names that share most of their parts (acme-orders ~ acme-orders-2), but never one short common word alone. */
export function similarNames(a: string, b: string): boolean {
  const left = tokens(a);
  const right = tokens(b);
  if (left.size === 0 || right.size === 0) return false;
  const shared = [...left].filter(token => right.has(token));
  if (shared.length === 0) return false;
  const union = new Set([...left, ...right]).size;
  return shared.length / union >= 0.5 && shared.join('').length >= 4;
}

function providerNames(project: MatchInput['project']): string[] {
  return [project.repository, project.name, project.id].filter((value): value is string => !!value?.trim()).map(lastSegment);
}

/**
 * Whether the candidate's Git remote is the repository the TRD names: true, false, or
 * null when it cannot tell (the TRD names none, or the folder has no remote).
 */
function remoteMatches(input: MatchInput, candidate: RepoCandidate): boolean | null {
  const repository = input.project.repository?.trim();
  if (!repository || !candidate.remote) return null;
  const wanted = sanitizeRemote(repository);
  // A TRD naming a full URL or path must match it entirely; a bare name matches the remote's last part.
  const bare = !/[/:]/.test(repository);
  return (!!wanted && wanted === candidate.remote) || (bare && lastSegment(candidate.remote) === normalizeName(repository));
}

function rankCandidate(input: MatchInput, candidate: RepoCandidate): RankedCandidate | null {
  const reasons: Array<{ rank: number; text: string }> = [];
  let chosenModule: string | null = null;
  const mapping = input.projectMapping;
  const remote = remoteMatches(input, candidate);
  // A remembered choice is a hint, not evidence: when the folder's own Git remote is a
  // different repository from the one the TRD names, the memory does not count.
  if (mapping && remote !== false && candidate.projectId === mapping.projectId && (!mapping.identity || mapping.identity === candidate.identity)) {
    reasons.push(mapping.module
      ? { rank: 2, text: `Previously connected for this ${input.project.name ?? 'external'} project, module ${mapping.module}.` }
      : { rank: 3, text: `Previously connected for this ${input.project.name ?? 'external'} project.` });
    chosenModule = mapping.module;
  }
  const names = providerNames(input.project);
  if (remote) reasons.push({ rank: 4, text: `Its Git remote matches the repository ${input.project.repository!.trim()} named in the TRD.` });
  for (const name of names) {
    const found = candidate.modules.find(path => lastSegment(path) === name);
    if (found) {
      reasons.push({ rank: 5, text: `Contains the requested module ${found}.` });
      chosenModule ??= found;
      break;
    }
  }
  const ownNames = [candidate.name, ...(candidate.aliases ?? [])].map(normalizeName);
  const named = names.find(name => ownNames.includes(name));
  if (named) reasons.push({ rank: 6, text: `Its name matches ${named} from the TRD.` });
  const id = input.externalId.toLowerCase();
  const branch = candidate.branches.find(name => name.toLowerCase().includes(id));
  if (branch) reasons.push({ rank: 7, text: `A local branch references this TRD: ${branch}.` });
  if (reasons.length === 0 && names.some(name => ownNames.some(own => similarNames(own, name)))) {
    reasons.push({ rank: SIMILARITY_RANK, text: 'Its folder name is similar to the project name in the TRD. A similar name is not proof.' });
  }
  if (reasons.length === 0) return null;
  reasons.sort((a, b) => a.rank - b.rank);
  return { candidate, module: chosenModule, reasons: reasons.map(reason => reason.text), rank: reasons[0]!.rank };
}

function compare(a: RankedCandidate, b: RankedCandidate): number {
  return a.rank - b.rank || b.reasons.length - a.reasons.length || a.candidate.name.localeCompare(b.candidate.name) || a.candidate.root.localeCompare(b.candidate.root);
}

export function matchRepository(input: MatchInput): MatchResult {
  const available = input.candidates.filter(candidate => !candidate.missing);
  if (input.confirmed) {
    const confirmed = input.candidates.find(candidate => candidate.projectId === input.confirmed!.projectId);
    if (!confirmed || confirmed.missing) {
      return { state: 'missing', candidates: confirmed ? [{ candidate: confirmed, module: input.confirmed.module, reasons: [], rank: 1 }] : [], problem: confirmed ? 'The connected repository folder is missing. It may have been moved or deleted.' : 'The connected repository is no longer registered.' };
    }
    const entry = { candidate: confirmed, module: input.confirmed.module, reasons: ['You connected this repository to this TRD.'], rank: 1 };
    if (input.confirmed.identity && input.confirmed.identity !== confirmed.identity) {
      return { state: 'conflict', candidates: [entry], problem: 'The repository at this folder is not the one you connected (its Git remote changed). Confirm it again.' };
    }
    return { state: 'confirmed', candidates: [entry] };
  }
  const rejected = new Set(input.rejected ?? []);
  const ranked = available.filter(candidate => !rejected.has(candidate.key)).map(candidate => rankCandidate(input, candidate)).filter((entry): entry is RankedCandidate => entry !== null).sort(compare);
  if (ranked.length === 0) return { state: 'not-connected', candidates: [] };
  const [best, second] = ranked;
  const tie = !!second && second.rank === best!.rank && second.reasons.length === best!.reasons.length;
  const state: MatchState = best!.rank >= SIMILARITY_RANK || tie ? 'ambiguous' : 'suggested';
  return { state, candidates: ranked.slice(0, 3) };
}
