import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@clerk/clerk-react";
import type { ReactNode } from "react";

import { trpc } from "./trpc.js";
import { Usage, useVisibleAction, type Observe } from "./usage.js";

const observe: Observe = action => {
  try {
    void trpc.analytics.observe.mutate({ operation: crypto.randomUUID(), action }).catch(() => undefined);
  } catch {
    // Unsupported browser or unavailable transport. Never interrupt the action.
  }
};

export function usePreference() {
  const { userId } = useAuth();
  const queryKey = ["account", "usage", userId] as const;
  const query = useQuery({
    queryKey, queryFn: () => trpc.analytics.preference.query(), enabled: !!userId, retry: false,
    staleTime: 30_000
  });
  return { query, queryKey };
}

function Entry() {
  useVisibleAction({ event: "trainer_opened" }, "entry");
  return null;
}

export function UsageProvider({ children }: { children: ReactNode }) {
  const { query } = usePreference();
  return <Usage.Provider value={query.isSuccess && query.data ? observe : null}>
    <Entry />
    {children}
  </Usage.Provider>;
}
