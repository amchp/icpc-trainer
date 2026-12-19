// This metadata is deliberately independent of all animation players.
export const ANIMATION_TOPICS = ["fundamentals", "complexity", "data-structures", "brute-force", "binary-search", "greedy", "graphs"] as const;
export type AnimationTopic = (typeof ANIMATION_TOPICS)[number];

export type AnimationSearch = { q?: string; topic?: AnimationTopic };

export function validateAnimationSearch(raw: Record<string, unknown>): AnimationSearch {
  const q = typeof raw.q === "string" ? raw.q.trim().slice(0, 200).trimEnd() : "";
  const topic = typeof raw.topic === "string" && ANIMATION_TOPICS.some((value) => value === raw.topic)
    ? raw.topic as AnimationTopic
    : undefined;
  return { ...(q ? { q } : {}), ...(topic ? { topic } : {}) };
}
