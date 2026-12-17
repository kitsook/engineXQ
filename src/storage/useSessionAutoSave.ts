import { useEffect } from 'react';
import { useGameStore } from '@/store/gameStore';
import { loadActiveSession, saveActiveSession } from './sessionPersistence';

/**
 * Loads the persisted active game session once on startup, then automatically
 * saves every subsequent game change (debounced) to IndexedDB for mid-game resume.
 */
export function useSessionAutoSave(): void {
  const hydrated = useGameStore((s) => s.hydrated);
  const version = useGameStore((s) => s.version);
  const hydrateFromSession = useGameStore((s) => s.hydrateFromSession);

  useEffect(() => {
    let cancelled = false;
    void loadActiveSession()
      .then((snapshot) => {
        if (!cancelled) {
          hydrateFromSession(snapshot);
        }
      })
      .catch(() => {
        if (!cancelled) {
          hydrateFromSession(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [hydrateFromSession]);

  useEffect(() => {
    if (!hydrated) return;
    const timer = window.setTimeout(() => {
      const snapshot = useGameStore.getState().toSessionSnapshot();
      void saveActiveSession(snapshot);
    }, 200);

    return () => window.clearTimeout(timer);
  }, [hydrated, version]);
}
