import { listWorkflowCommands, phaseTitle, workflowCommandSteps, type PromptTemplate } from '@ax-harness/core';
import type { ProviderStatus, TemplateSummary } from '@/lib/client/types';
import type { WorkflowSummary } from '@/lib/workflow-commands';
import { ANY_PHASE, ANY_PHASE_TITLE } from '@/lib/template-filter';
import { sessions, store } from './context';
import { detectClaude } from './providers/claude-code';

/** A template as pickers see it: no source text, and a template without a phase listed under ANY_PHASE. */
export function templateSummary(template: PromptTemplate): TemplateSummary {
  const { id, title, phase, skill, builtIn, description, hash, variables, inputs, tags } = template;
  return {
    id, title, phase: phase ?? ANY_PHASE, phaseTitle: phase ? phaseTitle(phase) : ANY_PHASE_TITLE,
    skill, builtIn, description, hash, variables: [...variables], inputs: [...inputs], tags: [...tags],
  };
}

/** Template list for pickers: no source text, which the pages do not need. */
export async function templateSummaries(): Promise<TemplateSummary[]> {
  const { templates } = await store().listTemplates();
  return templates.map(templateSummary);
}

/** The workflow commands (`/ax-task` …) from the harness catalog, for the composer and Search. */
export function workflowSummaries(): WorkflowSummary[] {
  return listWorkflowCommands().map(workflow => ({
    id: workflow.id,
    aliases: [...workflow.aliases],
    label: workflow.label,
    summary: workflow.summary,
    mode: workflow.mode,
    templateId: workflow.skill,
    access: workflow.access,
    manualOnly: workflow.manualOnly,
    claudeCommand: workflow.claudeCommand,
    inputs: [...workflow.inputs],
    ownSteps: [...workflow.steps],
    steps: workflowCommandSteps(workflow),
    approvals: [...workflow.approvals],
    context: [...workflow.context],
    outputs: [...workflow.outputs],
    example: workflow.example,
  }));
}

/** What is installed, whether it is switched on, and what is running, all as observed now. */
export async function providerStatus(): Promise<ProviderStatus> {
  const [claude, settings] = await Promise.all([detectClaude(), store().getSettings()]);
  return {
    claudeCode: claude.available
      ? { available: true, enabled: settings.claudeCode.enabled, version: claude.version }
      : { available: false, enabled: settings.claudeCode.enabled, reason: claude.reason },
    running: sessions().running(),
  };
}
