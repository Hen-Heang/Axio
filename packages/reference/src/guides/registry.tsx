import type { ComponentType } from 'react';
import type { GuideProps, GuideSlug } from '../lib/guides';
import { AdoptGuide, meta as adopt } from './adopt';
import { CommandsGuide, meta as commands } from './commands';
import { DailyGitGuide, meta as dailyGit } from './daily-git';
import { OwnDecisionsGuide, meta as ownDecisions } from './own-decisions';
import { ReviewGuide, meta as review } from './review';
import { TaskBriefGuide, meta as taskBrief } from './task-brief';
import { TraceFeatureGuide, meta as traceFeature } from './trace-feature';

export interface GuideMeta {
  title: string;
  description: string;
}

/** Each guide's page and its title and description, by slug, for an app that mounts them under one route. */
export const GUIDE_PAGES: Readonly<Record<GuideSlug, { meta: GuideMeta; Page: ComponentType<GuideProps> }>> = {
  adopt: { meta: adopt, Page: AdoptGuide },
  'daily-git': { meta: dailyGit, Page: DailyGitGuide },
  'own-decisions': { meta: ownDecisions, Page: OwnDecisionsGuide },
  'task-brief': { meta: taskBrief, Page: TaskBriefGuide },
  review: { meta: review, Page: ReviewGuide },
  'trace-feature': { meta: traceFeature, Page: TraceFeatureGuide },
  commands: { meta: commands, Page: CommandsGuide },
};
