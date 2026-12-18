import { randomBytes } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { isIdentifier } from '@ax-harness/core';
import { readBounded, writeAtomic } from './store';
import { GROUP_ROLE_OPTIONS, type GroupRoleName } from '../group-roles';

/*
 * Personal project groups: one logical project made of registered local repositories
 * (a frontend and its API, say). A group only names repositories Axio already has
 * registered; it never copies, moves or deletes a folder, and removing a repository from
 * a group only edits this file. Groups are Personal: every repository in one must be a
 * Personal project, which the caller checks through `isPersonal` (the store cannot know
 * the mode on its own). Kept in the data home as groups.json, never in a repository.
 *
 * Layout: { schemaVersion: 1, groups: ProjectGroup[] }. An unreadable file is reported and
 * never overwritten by a later write, so a damaged file is not silently replaced.
 */

export const GROUP_ROLES = GROUP_ROLE_OPTIONS.map(option => option.value) as readonly GroupRoleName[];
export type GroupRole = GroupRoleName;

export const MAX_GROUPS = 50;
export const MAX_MEMBERS = 8;
export const MAX_NAME = 80;
const FILE_LIMIT = 256 * 1024;

export interface GroupMember {
  projectId: string;
  role: GroupRole;
}

export interface ProjectGroup {
  id: string;
  name: string;
  /** In the person's order: the order services are listed and, by default, started in. */
  members: GroupMember[];
  /** The repository a new conversation starts in. Always a member, or null when there is none. */
  primaryProjectId: string | null;
  /** The member whose running service Preview opens by default. */
  previewProjectId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type GroupOperation =
  | { op: 'rename'; name: unknown }
  | { op: 'add'; projectId: unknown; role?: unknown }
  | { op: 'remove'; projectId: unknown }
  | { op: 'role'; projectId: unknown; role: unknown }
  | { op: 'move'; projectId: unknown; index: unknown }
  | { op: 'primary'; projectId: unknown }
  | { op: 'preview'; projectId: unknown }
  | { op: 'archive' }
  | { op: 'restore' };

export type GroupResult<T> = { ok: true; value: T } | { ok: false; status: number; error: string };

export interface GroupChecks {
  /** True only for a registered project that belongs to Personal mode. */
  isPersonal(projectId: string): Promise<boolean>;
}

const fail = (status: number, error: string) => ({ ok: false as const, status, error });
const isRole = (value: unknown): value is GroupRole => typeof value === 'string' && (GROUP_ROLES as readonly string[]).includes(value);

export function groupName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name || name.length > MAX_NAME || /[\u0000-\u001f\u007f]/.test(name)) return null;
  return name;
}

export const isGroupId = (value: unknown): value is string => typeof value === 'string' && /^group-[0-9a-f]{12}$/.test(value);

function parseGroup(value: unknown): ProjectGroup | null {
  if (!value || typeof value !== 'object') return null;
  const group = value as Partial<ProjectGroup>;
  const name = groupName(group.name);
  if (!isGroupId(group.id) || !name || !Array.isArray(group.members) || typeof group.createdAt !== 'string' || typeof group.updatedAt !== 'string') return null;
  const seen = new Set<string>();
  const members: GroupMember[] = [];
  for (const entry of group.members.slice(0, MAX_MEMBERS)) {
    const member = entry as Partial<GroupMember> | null;
    if (!member || !isIdentifier(member.projectId) || seen.has(member.projectId)) continue;
    seen.add(member.projectId);
    members.push({ projectId: member.projectId, role: isRole(member.role) ? member.role : 'other' });
  }
  const member = (id: unknown) => (typeof id === 'string' && seen.has(id) ? id : null);
  return {
    id: group.id, name, members,
    primaryProjectId: member(group.primaryProjectId) ?? members[0]?.projectId ?? null,
    previewProjectId: member(group.previewProjectId),
    archivedAt: typeof group.archivedAt === 'string' ? group.archivedAt : null,
    createdAt: group.createdAt, updatedAt: group.updatedAt,
  };
}

/** Reads groups.json. `unreadable` is true when a file exists but cannot be used. */
export function parseGroups(text: string): { groups: ProjectGroup[]; unreadable: boolean } {
  try {
    const value = JSON.parse(text) as { schemaVersion?: unknown; groups?: unknown };
    if (value.schemaVersion !== 1 || !Array.isArray(value.groups)) return { groups: [], unreadable: true };
    const groups: ProjectGroup[] = [];
    const claimed = new Set<string>();
    for (const entry of value.groups) {
      const group = parseGroup(entry);
      if (!group || groups.some(other => other.id === group.id)) continue;
      // A repository belongs to one group: a later group never takes one already listed.
      group.members = group.members.filter(member => !claimed.has(member.projectId));
      for (const member of group.members) claimed.add(member.projectId);
      if (group.primaryProjectId && !group.members.some(member => member.projectId === group.primaryProjectId)) group.primaryProjectId = group.members[0]?.projectId ?? null;
      if (group.previewProjectId && !group.members.some(member => member.projectId === group.previewProjectId)) group.previewProjectId = null;
      groups.push(group);
    }
    return { groups, unreadable: false };
  } catch {
    return { groups: [], unreadable: true };
  }
}

/**
 * A role suggested from what discovery found in a repository's own metadata. Only a
 * suggestion: the person sets the role.
 */
export function suggestRole(found: readonly string[]): GroupRole {
  const text = found.join(' ');
  if (/\b(Spring Boot|Gradle|Maven|NestJS|Express)\b/.test(text)) return 'backend';
  if (/\b(Next\.js|Nuxt|Vite|React|Vue|Angular|SvelteKit|Create React App)\b/.test(text)) return 'frontend';
  return 'other';
}

export class GroupStore {
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly home: string, private readonly checks: GroupChecks, private readonly now: () => Date = () => new Date()) {}

  private get file(): string {
    return join(this.home, 'groups.json');
  }

  async list(): Promise<{ groups: ProjectGroup[]; unreadable: boolean }> {
    const read = await readBounded(this.file, FILE_LIMIT);
    if (!read.ok) return { groups: [], unreadable: read.code !== 'ENOENT' };
    return parseGroups(read.text);
  }

  async get(id: string): Promise<ProjectGroup | null> {
    if (!isGroupId(id)) return null;
    return (await this.list()).groups.find(group => group.id === id) ?? null;
  }

  /** The group a repository belongs to, if any. */
  async groupOf(projectId: string): Promise<ProjectGroup | null> {
    return (await this.list()).groups.find(group => group.members.some(member => member.projectId === projectId)) ?? null;
  }

  private exclusive<T>(work: () => Promise<T>): Promise<T> {
    const next = this.queue.then(work, work);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private async save(groups: ProjectGroup[]): Promise<void> {
    await mkdir(this.home, { recursive: true });
    await writeAtomic(this.file, { schemaVersion: 1, groups }, FILE_LIMIT);
  }

  private async member(groups: ProjectGroup[], projectId: unknown, except?: string): Promise<GroupResult<string>> {
    if (!isIdentifier(projectId)) return fail(400, 'Choose a registered repository.');
    if (!(await this.checks.isPersonal(projectId))) return fail(409, 'Only Personal repositories can be in a Personal project group.');
    const owner = groups.find(group => group.id !== except && group.members.some(member => member.projectId === projectId));
    if (owner) return fail(409, `That repository is already in "${owner.name}". Remove it there first.`);
    return { ok: true, value: projectId };
  }

  async create(input: { name: unknown; members?: unknown }): Promise<GroupResult<ProjectGroup>> {
    const name = groupName(input.name);
    if (!name) return fail(400, `Name the group (at most ${MAX_NAME} characters).`);
    const requested = input.members === undefined ? [] : input.members;
    if (!Array.isArray(requested) || requested.length > MAX_MEMBERS) return fail(400, `A group holds at most ${MAX_MEMBERS} repositories.`);
    return this.exclusive(async () => {
      const current = await this.list();
      if (current.unreadable) return fail(500, 'groups.json cannot be read, so it is left as it is. Fix or move it, then try again.');
      if (current.groups.length >= MAX_GROUPS) return fail(400, `At most ${MAX_GROUPS} groups.`);
      const members: GroupMember[] = [];
      for (const entry of requested) {
        const item = (entry ?? {}) as { projectId?: unknown; role?: unknown };
        if (members.some(member => member.projectId === item.projectId)) return fail(400, 'A repository is listed twice.');
        const checked = await this.member(current.groups, item.projectId);
        if (!checked.ok) return checked;
        members.push({ projectId: checked.value, role: isRole(item.role) ? item.role : 'other' });
      }
      const at = this.now().toISOString();
      const group: ProjectGroup = {
        id: `group-${randomBytes(6).toString('hex')}`, name, members,
        primaryProjectId: members[0]?.projectId ?? null, previewProjectId: members.find(member => member.role === 'frontend')?.projectId ?? null,
        archivedAt: null, createdAt: at, updatedAt: at,
      };
      await this.save([...current.groups, group]);
      return { ok: true, value: group };
    });
  }

  async apply(id: string, operation: GroupOperation): Promise<GroupResult<ProjectGroup>> {
    if (!isGroupId(id)) return fail(404, 'No such group.');
    return this.exclusive(async () => {
      const current = await this.list();
      if (current.unreadable) return fail(500, 'groups.json cannot be read, so it is left as it is. Fix or move it, then try again.');
      const index = current.groups.findIndex(group => group.id === id);
      if (index < 0) return fail(404, 'No such group.');
      const group: ProjectGroup = { ...current.groups[index]!, members: current.groups[index]!.members.map(member => ({ ...member })) };
      const at = (projectId: unknown) => group.members.findIndex(member => member.projectId === projectId);
      switch (operation.op) {
        case 'rename': {
          const name = groupName(operation.name);
          if (!name) return fail(400, `Name the group (at most ${MAX_NAME} characters).`);
          group.name = name;
          break;
        }
        case 'add': {
          if (group.members.length >= MAX_MEMBERS) return fail(400, `A group holds at most ${MAX_MEMBERS} repositories.`);
          if (at(operation.projectId) >= 0) return fail(409, 'That repository is already in this group.');
          const checked = await this.member(current.groups, operation.projectId, group.id);
          if (!checked.ok) return checked;
          group.members.push({ projectId: checked.value, role: isRole(operation.role) ? operation.role : 'other' });
          group.primaryProjectId ??= checked.value;
          break;
        }
        case 'remove': {
          const position = at(operation.projectId);
          if (position < 0) return fail(404, 'That repository is not in this group.');
          group.members.splice(position, 1);
          if (group.primaryProjectId === operation.projectId) group.primaryProjectId = group.members[0]?.projectId ?? null;
          if (group.previewProjectId === operation.projectId) group.previewProjectId = null;
          break;
        }
        case 'role': {
          const position = at(operation.projectId);
          if (position < 0) return fail(404, 'That repository is not in this group.');
          if (!isRole(operation.role)) return fail(400, 'Unknown role.');
          group.members[position]!.role = operation.role;
          break;
        }
        case 'move': {
          const position = at(operation.projectId);
          if (position < 0) return fail(404, 'That repository is not in this group.');
          if (typeof operation.index !== 'number' || !Number.isInteger(operation.index) || operation.index < 0 || operation.index >= group.members.length) return fail(400, 'Invalid position.');
          const [moved] = group.members.splice(position, 1);
          group.members.splice(operation.index, 0, moved!);
          break;
        }
        case 'primary':
        case 'preview': {
          if (operation.op === 'preview' && operation.projectId === null) {
            group.previewProjectId = null;
            break;
          }
          if (at(operation.projectId) < 0) return fail(404, 'That repository is not in this group.');
          if (operation.op === 'primary') group.primaryProjectId = operation.projectId as string;
          else group.previewProjectId = operation.projectId as string;
          break;
        }
        case 'archive':
          group.archivedAt ??= this.now().toISOString();
          break;
        case 'restore':
          group.archivedAt = null;
          break;
        default:
          return fail(400, 'Unknown change.');
      }
      group.updatedAt = this.now().toISOString();
      const groups = [...current.groups];
      groups[index] = group;
      await this.save(groups);
      return { ok: true, value: group };
    });
  }

  /** Drops a repository that was removed from Axio from every group. The folder is untouched. */
  async forgetProject(projectId: string): Promise<void> {
    await this.exclusive(async () => {
      const current = await this.list();
      if (current.unreadable || !current.groups.some(group => group.members.some(member => member.projectId === projectId))) return;
      const at = this.now().toISOString();
      await this.save(current.groups.map(group => {
        if (!group.members.some(member => member.projectId === projectId)) return group;
        const members = group.members.filter(member => member.projectId !== projectId);
        return {
          ...group, members, updatedAt: at,
          primaryProjectId: group.primaryProjectId === projectId ? members[0]?.projectId ?? null : group.primaryProjectId,
          previewProjectId: group.previewProjectId === projectId ? null : group.previewProjectId,
        };
      }));
    });
  }
}
