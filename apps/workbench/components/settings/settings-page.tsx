'use client';

import type { ProviderStatus } from '@/lib/client/types';
import type { SettingsSection } from '@/lib/settings-sections';
import { SettingsView } from './settings-view';

/** The /settings page: the shared view, keeping ?section= in step so it can be linked to. */
export function SettingsPage({ initialSection, initialStatus, initialHome }: { initialSection: SettingsSection; initialStatus: ProviderStatus; initialHome: string }) {
  return (
    <SettingsView
      mode="page"
      initialSection={initialSection}
      initialStatus={initialStatus}
      initialHome={initialHome}
      onSectionChange={section => {
        // Replaces the address without a navigation, so nothing reloads.
        const url = new URL(window.location.href);
        url.searchParams.set('section', section);
        window.history.replaceState(window.history.state, '', url);
      }}
    />
  );
}
