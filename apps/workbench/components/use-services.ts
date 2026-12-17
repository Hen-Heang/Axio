'use client';

import { useCallback, useEffect, useState } from 'react';
import { get } from '@/lib/client/api';
import { MODE_CHANGED } from '@/lib/mode';
import { isLive, type ServiceView } from '@/lib/services-view';

/** Announced after a start, stop or restart, so every list refreshes at once. */
export const SERVICES_CHANGED = 'axio:services-changed';

export function announceServices() {
  window.dispatchEvent(new Event(SERVICES_CHANGED));
}

/**
 * The services and commands Axio started in this mode, read from /api/services. It polls
 * every 2 s while one is live and the page is visible, every 10 s otherwise, and never
 * when the tab is hidden: a list nobody looks at asks nothing.
 */
export function useServices(): { services: ServiceView[] | null; error: string | null; refresh: () => void } {
  const [services, setServices] = useState<ServiceView[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(() => {
    void get<{ services: ServiceView[] }>('/api/services').then(reply => {
      if (reply.ok) {
        setServices(reply.data.services);
        setError(null);
      } else {
        setError(reply.error);
      }
    });
  }, []);

  const live = services?.some(service => isLive(service.state)) ?? false;

  useEffect(() => {
    refresh();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') refresh();
    }, live ? 2000 : 10_000);
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener(SERVICES_CHANGED, refresh);
    window.addEventListener(MODE_CHANGED, refresh);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener(SERVICES_CHANGED, refresh);
      window.removeEventListener(MODE_CHANGED, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh, live]);

  return { services, error, refresh };
}
