import { useCallback, useEffect, useRef, useState } from "react";

import { getState, type DashboardState } from "@/lib/api";

/** Poll /api/state; refresh() forces an immediate refetch (call it after actions). */
export function useDashboardState(intervalMs = 4000) {
  const [state, setState] = useState<DashboardState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const alive = useRef(true);

  const refresh = useCallback(async () => {
    try {
      const s = await getState();
      if (alive.current) {
        setState(s);
        setError(null);
      }
    } catch (e) {
      if (alive.current) setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    alive.current = true;
    void refresh();
    const t = setInterval(() => void refresh(), intervalMs);
    return () => {
      alive.current = false;
      clearInterval(t);
    };
  }, [refresh, intervalMs]);

  return { state, error, refresh };
}
