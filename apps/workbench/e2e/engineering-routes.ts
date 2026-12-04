/**
 * Every engineering reference page, including two configuration details and three guides.
 *
 * Written out rather than derived from the sidebar, so a page added without being
 * checked here shows up as an omission in a diff instead of being covered silently.
 * A unit test checks this list against the pages that exist.
 */
export const ENGINEERING_ROUTES = [
  '/engineering',
  '/engineering/architecture',
  '/engineering/workflow',
  '/engineering/agents',
  '/engineering/skills',
  '/engineering/profiles',
  '/engineering/policies',
  '/engineering/tools',
  '/engineering/quality',
  '/engineering/evals',
  '/engineering/runs',
  '/engineering/adoption',
  '/engineering/config',
  '/engineering/config/agent/planner',
  '/engineering/config/profile/nextjs-react',
  '/engineering/docs',
  '/engineering/guides',
  '/engineering/guides/daily-git',
  '/engineering/guides/trace-feature',
  '/engineering/guides/follow-request',
] as const;
