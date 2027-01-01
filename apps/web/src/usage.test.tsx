import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";

import { UsageProvider } from "./UsageProvider.js";
import { useFeatureView, useUsage } from "./usage.js";

const api = vi.hoisted(() => ({ preference: vi.fn(), observe: vi.fn().mockResolvedValue(undefined) }));
vi.mock("@clerk/clerk-react", () => ({ useAuth: () => ({ userId: "example" }) }));
vi.mock("./trpc.js", () => ({
  trpc: { analytics: { preference: { query: api.preference }, observe: { mutate: api.observe } } }
}));

function Page({ mode }: { mode: "practice" | "upsolving" }) {
  useFeatureView(mode);
  const observe = useUsage();
  return <button onClick={() => observe({ event: "problem_launched", feature: mode })}>Launch</button>;
}

afterEach(cleanup);

it("gates visible actions, ignores remount effects and counts mode changes without sending URLs", async () => {
  const client = new QueryClient();
  api.preference.mockResolvedValue(false);
  const page = (mode: "practice" | "upsolving") =>
    <StrictMode><QueryClientProvider client={client}>
      <UsageProvider><Page mode={mode} /></UsageProvider>
    </QueryClientProvider></StrictMode>;
  const { rerender } = render(page("practice"));
  const key = ["account", "usage", "example"];
  await waitFor(() => expect(client.getQueryData(key)).toBe(false));
  fireEvent.click(screen.getByRole("button"));
  expect(api.observe).not.toHaveBeenCalled();
  client.setQueryData(key, true);
  await waitFor(() => expect(api.observe).toHaveBeenCalledTimes(2));
  rerender(page("practice"));
  rerender(page("upsolving"));
  fireEvent.click(screen.getByRole("button"));
  const inputs = api.observe.mock.calls.map(([input]) => input);
  expect(inputs.map(input => input.action)).toEqual([
    { event: "trainer_opened" },
    { event: "feature_viewed", feature: "practice" },
    { event: "feature_viewed", feature: "upsolving" },
    { event: "problem_launched", feature: "upsolving" }
  ]);
  expect(new Set(inputs.map(input => input.operation)).size).toBe(4);
});
