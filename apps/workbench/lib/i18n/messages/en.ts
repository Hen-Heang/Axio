/*
 * English, the source catalog. Every other language is checked against it: a key that
 * is not here is a type error there, and a translation must keep the same {placeholders}.
 * Group keys by the surface that shows them. A sentence is one message: never build one
 * from fragments, because word order differs between English, Korean and Khmer.
 */
export const en = {
  views: {
    switcher: 'Workspace view',
    code: { label: 'Code', description: 'Changed files and their recorded diffs, read-only' },
    agent: { label: 'Agent', description: 'Conversations, decisions and the composer' },
    review: { label: 'Review', description: 'Changes, checks, acceptance and handoff' },
    tabTitle: '{label}: {description} ({shortcut})',
  },
  shortcuts: {
    palette: 'Open the command palette: projects, tasks, sessions, templates, views and settings',
    send: 'Send from a composer, or record a pasted reply',
    views: 'Switch the task page to Code, Agent or Review',
    findInConversation: 'Find in the open conversation, when the conversation has focus',
    tabs: 'Move between Code, Agent and Review, or between task panel tabs, when one has focus',
    resize: 'Resize the task panel when its edge has focus',
    escape: 'Close the command palette or the conversation search and return focus',
    terminal: 'Show or hide the task terminal',
  },
  terminal: {
    heading: 'Terminal',
    show: 'Show terminal',
    hide: 'Hide terminal',
    tabs: 'Terminals',
    new: 'New terminal',
    newTitle: 'New terminal in {root}',
    stop: 'Stop and close {title}',
    layout: 'Terminal layout',
    single: 'Single',
    split: 'Split',
    grid: 'Grid',
    empty: 'No terminal open. New terminal starts your shell in {root}.',
    note: 'Runs as you in the project folder. Keys typed here go to the shell, except Alt+1–3 and Ctrl+`. Closing this page keeps terminals running; they end when you close them or stop Axio.',
    exited: 'exited',
    exitedLine: 'Process exited with code {code}.',
    disconnected: 'This terminal is no longer running.',
  },
  conversationSearch: {
    open: 'Find in conversation',
    label: 'Find in this conversation',
    placeholder: 'Find in this conversation',
    previous: 'Previous match',
    next: 'Next match',
    close: 'Close search',
    count: '{current} of {total}',
    none: 'No matches',
    scope: 'Searches only the messages on this page. Nothing is indexed or sent anywhere.',
  },
} as const;
