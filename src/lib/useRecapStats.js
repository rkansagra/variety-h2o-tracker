import { useEffect, useState } from "react";
import { useUser } from "../userContext";
import { isRecapMonth, recapPeriod } from "./recap";

// Whether the recap is offered right now: in a quarter's first month (isRecapMonth()), on the web
// and in the Android app alike (lib/recapImage.js shares natively there).
export function recapAvailable(now = new Date()) {
  return isRecapMonth(now);
}

// Loads the signed-in customer's stats for the last quarter's recap (ROADMAP item Q). `enabled`
// false skips the request (signed out, the admin, outside a recap month).
// Returns { period, stats, error, loading }; stats is null until loaded or when it failed.
export function useRecapStats(enabled) {
  const { fetchMyRecapStats } = useUser();
  const [period] = useState(() => recapPeriod());
  // The answer to the last request, tagged with the period it was for, so `loading` can be worked
  // out instead of set from inside the effect.
  const [result, setResult] = useState(null);
  const active = Boolean(enabled && fetchMyRecapStats);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    fetchMyRecapStats({ start: period.start, end: period.end }).then((response) => {
      if (cancelled) return;
      setResult(response.ok
        ? { start: period.start, stats: response.stats, error: "" }
        : { start: period.start, stats: null, error: response.message || "Couldn't load your recap" });
    });
    return () => {
      cancelled = true;
    };
    // fetchMyRecapStats is a new function each render of UserProvider; load once per screen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, period.start, period.end]);

  const current = active && result?.start === period.start ? result : null;
  return {
    period,
    stats: current?.stats ?? null,
    error: current?.error ?? "",
    loading: active && !current,
  };
}
