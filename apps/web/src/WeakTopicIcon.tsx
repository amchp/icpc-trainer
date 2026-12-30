import {
  ArrowDownWideNarrow, ArrowLeftRight, AudioWaveform, Binary, Blocks, Boxes,
  CalendarClock, CaseSensitive, ChartSpline, ChevronsRightLeft, CodeXml, Coins,
  Combine, Dices, Divide, DraftingCompass, Gamepad2, GitBranch, GitCompareArrows, GitMerge,
  Grid3X3, Hash, Layers, ListTree, MessagesSquare, MousePointerClick, Network,
  Parentheses, Radical, Route, ScanSearch, Sigma, Sparkles, Split, Table2, Tag,
  ToggleRight, Waypoints, Workflow, type LucideIcon
} from "lucide-react";

import { cn } from "./lib.js";

const icons = new Map<string, [LucideIcon, string]>([
  ["2-sat", [ToggleRight, "text-violet-300"]],
  ["binary search", [ScanSearch, "text-amber-300"]],
  ["bitmasks", [Binary, "text-violet-300"]],
  ["brute force", [Boxes, "text-orange-300"]],
  ["chinese remainder theorem", [Divide, "text-blue-300"]],
  ["combinatorics", [Combine, "text-violet-300"]],
  ["communication", [MessagesSquare, "text-sky-300"]],
  ["constructive algorithms", [Blocks, "text-orange-300"]],
  ["data structures", [Layers, "text-rose-300"]],
  ["dfs and similar", [GitBranch, "text-emerald-300"]],
  ["divide and conquer", [Split, "text-orange-300"]],
  ["dp", [Table2, "text-violet-300"]],
  ["dsu", [GitMerge, "text-emerald-300"]],
  ["expression parsing", [Parentheses, "text-sky-300"]],
  ["fft", [AudioWaveform, "text-blue-300"]],
  ["flows", [Workflow, "text-emerald-300"]],
  ["games", [Gamepad2, "text-rose-300"]],
  ["geometry", [DraftingCompass, "text-blue-300"]],
  ["graph matchings", [GitCompareArrows, "text-emerald-300"]],
  ["graphs", [Waypoints, "text-emerald-300"]],
  ["greedy", [Coins, "text-emerald-300"]],
  ["hashing", [Hash, "text-violet-300"]],
  ["implementation", [CodeXml, "text-sky-300"]],
  ["interactive", [MousePointerClick, "text-sky-300"]],
  ["math", [Sigma, "text-blue-300"]],
  ["matrices", [Grid3X3, "text-violet-300"]],
  ["meet-in-the-middle", [ChevronsRightLeft, "text-orange-300"]],
  ["number theory", [Radical, "text-blue-300"]],
  ["probabilities", [Dices, "text-violet-300"]],
  ["schedules", [CalendarClock, "text-amber-300"]],
  ["shortest paths", [Route, "text-emerald-300"]],
  ["sortings", [ArrowDownWideNarrow, "text-violet-300"]],
  ["string suffix structures", [ListTree, "text-rose-300"]],
  ["strings", [CaseSensitive, "text-rose-300"]],
  ["ternary search", [ChartSpline, "text-amber-300"]],
  ["trees", [Network, "text-emerald-300"]],
  ["two pointers", [ArrowLeftRight, "text-amber-300"]],
  ["*special", [Sparkles, "text-amber-300"]]
]);

export function WeakTopicIcon({ tag }: { tag: string }) {
  const [Icon, color] = icons.get(tag) ?? [Tag, "text-blue-300"];
  return (
    <span className={cn("grid size-7 shrink-0 place-items-center rounded-lg border border-current/20 bg-current/10 sm:size-9", color)}>
      <Icon className="size-4 sm:size-5" aria-hidden="true" />
    </span>
  );
}
