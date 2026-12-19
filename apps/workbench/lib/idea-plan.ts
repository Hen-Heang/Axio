/*
 * The first message of an idea's planning session. The idea has no repository yet, so
 * the assistant runs read-only in an empty folder and is asked for a proposal in fixed
 * sections the person can read, edit and approve. Nothing here widens what it may do.
 */

export const IDEA_PLAN_SECTIONS = [
  'Summary',
  'Who it is for',
  'First version (must have)',
  'Later',
  'Technology',
  'Project structure',
  'Data',
  'Milestones',
  'Risks and open questions',
  'How we will know it works',
] as const;

export function ideaPlanPrompt(title: string, description: string): string {
  const idea = [title.trim(), description.trim()].filter(Boolean).join('\n\n');
  return [
    'I have an idea for a new software project. There is no code yet: the current folder is empty on purpose. Do not create, edit or run anything. Write a plan I can review.',
    '',
    '<idea>',
    idea,
    '</idea>',
    '',
    'Reply in Markdown with exactly these second-level headings, in this order:',
    ...IDEA_PLAN_SECTIONS.map(section => `## ${section}`),
    '',
    'Keep it short and concrete. Under "First version" list only what the first usable version needs. Under "Technology" suggest a stack and say why, preferring common, well-supported choices. Under "Project structure" show the folders and main files of the first version. Under "Milestones" give numbered steps a developer can build and check one at a time. Under "How we will know it works" give checks a person can run. If something important is unclear, ask about it under "Risks and open questions" instead of guessing.',
  ].join('\n');
}

/** The plan's sections as written, for an outline; text before the first heading is kept as an introduction. */
export function planSections(text: string): { heading: string | null; body: string }[] {
  const sections: { heading: string | null; body: string }[] = [];
  let current: { heading: string | null; lines: string[] } = { heading: null, lines: [] };
  for (const line of text.replace(/\r\n/g, '\n').split('\n')) {
    const match = /^##\s+(.+?)\s*#*\s*$/.exec(line);
    if (match) {
      if (current.heading !== null || current.lines.some(item => item.trim())) sections.push({ heading: current.heading, body: current.lines.join('\n').trim() });
      current = { heading: match[1]!, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.heading !== null || current.lines.some(item => item.trim())) sections.push({ heading: current.heading, body: current.lines.join('\n').trim() });
  return sections;
}

const COMMAND = /^(?:npm|npx|pnpm|yarn|bun|node|deno|python3?|pip3?|uv|go|cargo|mvn|\.\/mvnw|gradle|\.\/gradlew|java|git|open|make)\b[^`\n]{0,120}$/;

/**
 * What the Approve & Build summary shows from a plan: the first version's items, the
 * technology line, and the commands the plan mentions in code spans or blocks — the ones
 * Claude Code is likely to ask to run. These are read from the plan as text, for the
 * person to see; Axio runs none of them, and Claude Code still asks before each.
 */
export function planSummary(text: string): { firstVersion: string[]; technology: string | null; commands: string[] } {
  const sections = planSections(text);
  const body = (name: string) => sections.find(section => section.heading?.toLowerCase().startsWith(name.toLowerCase()))?.body ?? '';
  const items = (value: string) => value.split('\n').map(line => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '').trim()).filter(Boolean);
  const technology = items(body('Technology'))[0] ?? null;
  const commands = new Set<string>();
  for (const match of text.matchAll(/`([^`\n]+)`/g)) if (COMMAND.test(match[1]!.trim())) commands.add(match[1]!.trim());
  for (const block of text.matchAll(/```[a-z]*\n([\s\S]*?)```/g)) {
    for (const line of block[1]!.split('\n')) {
      const command = line.replace(/^\s*\$\s*/, '').trim();
      if (COMMAND.test(command)) commands.add(command);
    }
  }
  return { firstVersion: items(body('First version')).slice(0, 6), technology, commands: [...commands].slice(0, 8) };
}
