import { useQuery } from "@tanstack/react-query";
import { ChevronDown, Users } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, DropdownContent, DropdownTrigger } from "./components/ui.js";
import { JudgeDisplay } from "./JudgeDisplay.js";
import { combineTeam } from "./problemTeam.js";
import { queryKeys, trainingStaleTime } from "./queryKeys.js";
import { trpc } from "./trpc.js";

export function useProblemTeam() {
  const [open, setOpen] = useState(false);
  const [excluded, setExcluded] = useState<number[]>([]);
  const query = useQuery({
    queryKey: queryKeys.problemTeam,
    queryFn: ({ signal }) => trpc.findProblems.team.query(undefined, { signal }),
    enabled: open || excluded.length > 0,
    staleTime: trainingStaleTime,
    retry: false
  });
  const combined = useMemo(() => query.data && combineTeam(query.data, excluded), [query.data, excluded]);
  const reset = () => {
    setExcluded([]);
    setOpen(false);
  };
  return { open, setOpen, query, combined, excluded, setExcluded, reset };
}

export type ProblemTeamState = ReturnType<typeof useProblemTeam>;

export function ProblemTeamFilter({ team }: { team: ProblemTeamState }) {
  const { t } = useTranslation("training");
  const { open, setOpen, query, combined, excluded, setExcluded } = team;
  const root = useRef<HTMLDivElement>(null);
  const selected = combined?.selected;
  const close = useCallback(() => {
    setOpen(false);
    root.current?.querySelector("button")?.focus();
  }, [setOpen]);
  useEffect(() => {
    if (!open) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    const outside = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener("keydown", escape);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    return () => {
      document.removeEventListener("keydown", escape);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
    };
  }, [open, setOpen, close]);

  return <div ref={root} className="relative ph-no-capture ph-mask">
    <DropdownTrigger aria-haspopup="dialog" aria-expanded={open} aria-label={t("team.choose")}
      title={selected?.map(m => m.handle).join(", ") || undefined}
      className="h-10 min-w-0 max-w-52 gap-2 aria-expanded:border-blue-400" onClick={() => setOpen(!open)}>
      <Users size={16} aria-hidden="true" />
      <span className="truncate">{t("team.label")}{selected ? " · " + (selected.length === 1 ? selected[0]!.handle : selected.length) : ""}</span>
      <ChevronDown size={14} aria-hidden="true" />
    </DropdownTrigger>
    {open && <DropdownContent className="w-80 p-3 text-sm text-zinc-100" role="dialog" aria-label={t("team.choose")}>
      <p className="mb-2 text-xs text-zinc-400">{t("team.hint")}</p>
      {query.isPending && <p role="status">{t("loading")}</p>}
      {query.isError && <Button variant="secondary" onClick={() => void query.refetch()}>{t("retry")}</Button>}
      {query.data?.members.length === 0 && <p>{t("team.empty")}</p>}
      {query.data?.members.map(m => (
        <label key={m.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-zinc-800">
          <input type="checkbox" className="size-4 accent-blue-500" checked={!excluded.includes(m.id)}
            onChange={e => setExcluded(e.target.checked ? excluded.filter(id => id !== m.id) : [...excluded, m.id])} />
          <JudgeDisplay judge={m.judge} /><span className="break-all">{m.handle}</span>
        </label>
      ))}
      <div className="sticky -bottom-3 mt-2 flex justify-between gap-2 border-t border-zinc-800 bg-zinc-950 py-2">
        <Button variant="ghost" disabled={!combined} onClick={() => setExcluded([])}>{t("team.selectAll")}</Button>
        <Button onClick={close}>{t("team.done")}</Button>
      </div>
    </DropdownContent>}
  </div>;
}
