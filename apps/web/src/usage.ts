import { createContext, useContext, useEffect, useRef } from "react";
import type { trpc } from "./trpc.js";

type Action = Parameters<typeof trpc.analytics.observe.mutate>[0]["action"];
export type Feature = Extract<Action, { event: "feature_viewed" }>["feature"];
export type Observe = (action: Action) => void;
export const Usage = createContext<Observe | null>(null);
const ignore: Observe = () => undefined;
export const useUsage = () => useContext(Usage) ?? ignore;

// Track the visible destination, independent of query retries, redirects and preloading.
export function useVisibleAction(action: Action | null, key: string | null) {
  const observe = useContext(Usage);
  const last = useRef<string | null>(null);
  useEffect(() => {
    if (!observe || !action || !key) {
      last.current = null;
      return;
    }
    const visible = () => {
      if (document.hidden || last.current === key) return;
      last.current = key;
      observe(action);
    };
    visible();
    document.addEventListener("visibilitychange", visible);
    return () => document.removeEventListener("visibilitychange", visible);
  }, [action, key, observe]);
}

export function useFeatureView(feature: Feature | null, key: string | null = feature) {
  useVisibleAction(feature && { event: "feature_viewed", feature }, key);
}
