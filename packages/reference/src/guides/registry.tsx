import type { ComponentType } from 'react';
import type { GuideProps, GuideSlug } from '../lib/guides';
import { AdoptGuide, meta as adopt } from './adopt';
import { CodebaseGuide, meta as codebase } from './codebase';
import { CommandsGuide, meta as commands } from './commands';
import { DailyGitGuide, meta as dailyGit } from './daily-git';
import { DebuggingGuide, meta as debugging } from './debugging';
import { FollowRequestGuide, meta as followRequest } from './follow-request';
import { FoundationsGuide, meta as foundations } from './foundations';
import { OwnDecisionsGuide, meta as ownDecisions } from './own-decisions';
import { ReviewGuide, meta as review } from './review';
import { TaskBriefGuide, meta as taskBrief } from './task-brief';
import { TraceFeatureGuide, meta as traceFeature } from './trace-feature';
import { WorkPromptsGuide, meta as workPrompts } from './work-prompts';

export interface GuideMeta {
  title: string;
  description: string;
}

/** Each guide's page and its title and description, by slug, for an app that mounts them under one route. */
export const GUIDE_PAGES: Readonly<Record<GuideSlug, { meta: GuideMeta; Page: ComponentType<GuideProps> }>> = {
  adopt: { meta: adopt, Page: AdoptGuide },
  foundations: { meta: foundations, Page: FoundationsGuide },
  'follow-request': { meta: followRequest, Page: FollowRequestGuide },
  debugging: { meta: debugging, Page: DebuggingGuide },
  codebase: { meta: codebase, Page: CodebaseGuide },
  'work-prompts': { meta: workPrompts, Page: WorkPromptsGuide },
  'daily-git': { meta: dailyGit, Page: DailyGitGuide },
  'own-decisions': { meta: ownDecisions, Page: OwnDecisionsGuide },
  'task-brief': { meta: taskBrief, Page: TaskBriefGuide },
  review: { meta: review, Page: ReviewGuide },
  'trace-feature': { meta: traceFeature, Page: TraceFeatureGuide },
  commands: { meta: commands, Page: CommandsGuide },
};
