import type { ContestRun } from "@icpc-trainer/api";
import { Check, ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { DropdownContent, DropdownItem, DropdownTrigger } from "./components/ui.js";

export function SolveCountFilter({ run, bySolved, selected, onChange }: {
  run: ContestRun;
  bySolved: ContestRun["bySolved"];
  selected: number[];
  onChange: (totals: number[]) => void;
}) {
  const { t } = useTranslation("contests");
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // A solve total can occur in both original and virtual standings.
  const options = Array.from(Map.groupBy(bySolved, group => group.total), ([total, rows]) => ({
    total, peers: rows.reduce((sum, group) => sum + group.peers, 0)
  })).sort((a, b) => a.total - b.total);
  const groups = options.filter(group => selected.includes(group.total));
  const totals = groups.map(group => group.total);
  const count = groups.reduce((sum, group) => sum + group.peers, 0);
  const all = !groups.length;
  const consecutive = totals.length > 2 && totals.at(-1)! - totals[0]! === totals.length - 1;
  const trigger = t(run.qojOriginal ? "filterBySolves" : "compareWith");
  const allLabel = run.qojOriginal ? "allSolveCounts" : run.comparison === "friends" ? "allFriends" : run.comparison === "qoj" ? "allEntries" : "allTeams";
  const label = all ? t(allLabel, { count: run.peers })
    : totals.length === 1 ? t("exactSolves", { count: totals[0] })
    : t("multipleSolves", { totals: consecutive ? `${totals[0]}–${totals.at(-1)}` : totals.join(", ") });
  const compact = !consecutive && totals.length > 3
    ? t("selectedTotals", { count: totals.length }) : label;

  // The shared popover becomes focusable after its own layout effect.
  useLayoutEffect(() => {
    if (open) root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const closeOutside = (event: PointerEvent) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, [open]);

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (open && event.key === "Tab") setOpen(false);
    if (open && event.key === "Escape") {
      event.preventDefault();
      setOpen(false);
      root.current?.querySelector("button")?.focus();
    }
    if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    if (!open) {
      setOpen(true);
      return;
    }
    const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemcheckbox"]'));
    const current = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
      : (current + (event.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
    items[next]?.focus();
  };

  return (
    <div ref={root} className="relative w-60 max-w-full" onKeyDown={onKeyDown}
      onBlur={event => {
        if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}>
      <DropdownTrigger
        aria-label={trigger}
        aria-description={all ? label : `${label} · ${t(run.comparison ? "entryCount" : "teamCount", { count })}`}
        aria-haspopup="menu"
        aria-expanded={open}
        className="w-full min-w-0"
        disabled={!options.length}
        onClick={() => setOpen(value => !value)}
      >
        <span className="min-w-0 flex-1 truncate text-left" title={label}>{compact}</span>{" "}
        {!all && <span className="text-xs font-normal tabular-nums text-zinc-400">{t(run.comparison ? "entryCount" : "teamCount", { count })}</span>}
        <ChevronDown className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
      </DropdownTrigger>
      {open && (
        <DropdownContent align="start" role="menu" aria-label={trigger} className="w-60">
          {[{ total: null, peers: run.peers }, ...options].map(({ total, peers }) => {
            const checked = total === null ? all : totals.includes(total);
            return (
              <DropdownItem key={total ?? "all"} role="menuitemcheckbox" aria-checked={checked}
                tabIndex={-1}
                onClick={() => onChange(total === null ? [] : checked
                  ? totals.filter(value => value !== total) : [...totals, total])}>
                <span className="w-4 text-blue-300">
                  {checked && <Check className="size-3.5" aria-hidden="true" />}
                </span>
                <span className="flex-1">{total === null ? t(allLabel, { count: peers }) : t("exactSolves", { count: total })}</span>{" "}
                {total !== null && <span className="text-xs tabular-nums text-zinc-400">{t(run.comparison ? "entryCount" : "teamCount", { count: peers })}</span>}
              </DropdownItem>
            );
          })}
        </DropdownContent>
      )}
    </div>
  );
}
