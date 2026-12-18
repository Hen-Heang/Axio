/** Roles a repository can have in a Personal project group (mirrors lib/server/groups.ts). */
export type GroupRoleName = 'frontend' | 'backend' | 'service' | 'worker' | 'database' | 'other';

export const GROUP_ROLE_OPTIONS: { value: GroupRoleName; label: string }[] = [
  { value: 'frontend', label: 'Frontend' },
  { value: 'backend', label: 'Backend' },
  { value: 'service', label: 'Service' },
  { value: 'worker', label: 'Worker' },
  { value: 'database', label: 'Database' },
  { value: 'other', label: 'Other' },
];
