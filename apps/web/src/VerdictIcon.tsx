import { Check, Clock3, MemoryStick, TriangleAlert, X } from "lucide-react";

const icons = { AC: Check, WA: X, TLE: Clock3, RTE: TriangleAlert, MLE: MemoryStick };

export function VerdictIcon({ verdict }: { verdict: keyof typeof icons }) {
  const Icon = icons[verdict];
  return <span className="ct-symbol" data-verdict={verdict} aria-hidden="true">
    <Icon size={14} strokeWidth={verdict === "AC" || verdict === "WA" ? 3.5 : 2.4} />
  </span>;
}
