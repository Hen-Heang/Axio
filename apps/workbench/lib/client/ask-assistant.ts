/**
 * Puts text in the task's composer, as a draft: the conversation's own pane listens for
 * this and never sends it. Used by "Ask AI to fix" on a failed check.
 */
export const ASK_ASSISTANT = 'axio:ask-assistant';

export function askAssistant(text: string): void {
  window.dispatchEvent(new CustomEvent(ASK_ASSISTANT, { detail: { text } }));
}
