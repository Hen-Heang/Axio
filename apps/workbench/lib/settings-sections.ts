/*
 * The Settings sections, in order. Plain data, so the server page (deep links such as
 * /settings?section=terminal), the dialog, the command palette and the tests share it.
 * Only sections with settings that do something are listed.
 */
export const SETTINGS_SECTION_IDS = ['general', 'appearance', 'connections', 'terminal', 'providers', 'shortcuts', 'about'] as const;
export type SettingsSection = (typeof SETTINGS_SECTION_IDS)[number];

export const SETTINGS_SECTION_LABEL: Record<SettingsSection, string> = {
  general: 'General',
  appearance: 'Appearance',
  connections: 'Connections',
  terminal: 'Terminal',
  providers: 'AI Providers',
  shortcuts: 'Shortcuts',
  about: 'About',
};

/** An unknown or missing section opens General. */
export function parseSection(value: string | null | undefined): SettingsSection {
  return (SETTINGS_SECTION_IDS as readonly string[]).includes(value ?? '') ? value as SettingsSection : 'general';
}
