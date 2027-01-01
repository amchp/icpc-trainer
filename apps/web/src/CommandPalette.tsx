import { useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, CornerDownLeft, Gavel, History, Plug, Search, type LucideIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths, learningGuides, navDestination, protectedNavGroups, type NavGroupId } from "./appNavigation.js";
import type { ContestSearch, ProblemSearch } from "./trainingFilters.js";
import { cn } from "./lib.js";
import { navIcons } from "./NavGroupMenu.js";

export interface PaletteEntry {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly to: string;
  readonly keywords: string;
  readonly hash?: string;
  readonly section?: NavGroupId | "contests" | "account";
  readonly search?: ProblemSearch | ContestSearch;
  readonly description?: string;
  readonly icon?: LucideIcon;
  /** Roadmap position, shown instead of an icon for guides. */
  readonly step?: number;
}

const normalize = (text: string) => text.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export const filterPaletteEntries = (entries: readonly PaletteEntry[], query: string): PaletteEntry[] => {
  const term = normalize(query.trim());
  if (!term) return [...entries];
  const tokens = term.split(/\s+/);
  const rank = (entry: PaletteEntry) => {
    const label = normalize(entry.label);
    if (label === term) return 0;
    if (label.startsWith(term)) return 1;
    return normalize(entry.keywords).includes(term) ? 2 : 3;
  };
  return entries.filter((entry) => {
    const haystack = normalize(`${entry.label} ${entry.group} ${entry.keywords} ${entry.description ?? ""}`);
    return tokens.every((token) => haystack.includes(token));
  }).sort((a, b) => rank(a) - rank(b));
};

export function useCommandPaletteShortcut(onOpen: () => void): void {
  const onOpenRef = useRef(onOpen);
  onOpenRef.current = onOpen;

  useEffect(() => {
    const openOnShortcut = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenRef.current();
      }
    };
    window.addEventListener("keydown", openOnShortcut);
    return () => window.removeEventListener("keydown", openOnShortcut);
  }, []);
}

export const isMacPlatform = (): boolean =>
  typeof navigator !== "undefined" && /mac/i.test(navigator.platform);

export function usePaletteEntries(): readonly PaletteEntry[] {
  const { t } = useTranslation("shell");
  const { t: resources } = useTranslation("resources");

  return useMemo<readonly PaletteEntry[]>(() => {
    const aliases: Record<string, string> = {
      [appPaths.findProblems]: t("palette.problemKeywords"),
      [appPaths.contests]: `${t("sections.contestsLabel")} ${t("palette.contestKeywords")}`,
      [appPaths.profiles]: t("palette.add"),
      [appPaths.friends]: t("palette.add"),
      [appPaths.recap]: t("home.journalKeywords")
    };
    return [
      ...protectedNavGroups(t).flatMap((group) => group.items.map((item) => ({
        id: item.to,
        label: item.label,
        group: group.label,
        section: item.to === appPaths.contests ? "contests" as const : group.id,
        ...navDestination(item.to),
        keywords: aliases[item.to] ?? "",
        description: item.description,
        icon: navIcons[item.to]
      }))),
      {
        id: "contest-finder",
        label: t("nav.contestFinder"),
        group: t("sections.contestsLabel"),
        section: "contests",
        to: appPaths.contests,
        search: { participation: "not-participated" },
        keywords: "",
        description: t("navDescriptions.contestFinder"),
        icon: navIcons[appPaths.contestFinder]
      },
      {
        id: "contest-history",
        label: t("sections.contests"),
        group: t("sections.contestsLabel"),
        section: "contests",
        to: appPaths.contests,
        search: { participation: "participated" },
        keywords: "",
        description: t("home.history"),
        icon: History
      },
      ...learningGuides.map((guide, index) => ({
        id: guide.to,
        label: resources(guide.labelKey),
        group: t("palette.guidesGroup"),
        to: guide.to,
        keywords: guide.id.replaceAll("-", " "),
        description: t("palette.guideStep", { step: index + 1, total: learningGuides.length }),
        step: index + 1
      })),
      {
        id: appPaths.judges,
        label: t("userMenu.judges"),
        group: t("palette.accountGroup"),
        section: "account",
        to: appPaths.judges,
        keywords: `${t("home.connectJudge")} codeforces qoj leetcode clist`,
        description: t("palette.judgesDescription"),
        icon: Gavel
      },
      {
        id: "mcp",
        label: t("home.mcp"),
        group: t("palette.accountGroup"),
        section: "account",
        to: appPaths.judges,
        hash: "mcp",
        keywords: "model context protocol code review revisión de código",
        description: t("home.mcpDescription"),
        icon: Plug
      }
    ];
  }, [resources, t]);
}

export function CommandPalette({
  open,
  onOpenChange
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const { t } = useTranslation("shell");
  const navigate = useNavigate();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const entries = usePaletteEntries();
  const results = useMemo(() => filterPaletteEntries(entries, query), [entries, query]);
  const activeEntry = results[activeIndex];
  const optionId = (entry: PaletteEntry) => `${listId}-${entry.id.replace(/[^a-z0-9]/gi, "-")}`;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (open) {
      setQuery("");
      setActiveIndex(0);
      if (dialog?.open !== true) dialog?.showModal?.();
      inputRef.current?.focus();
    } else if (dialog?.open === true) {
      dialog.close();
    }
  }, [open]);

  useEffect(() => {
    if (activeEntry === undefined) return;
    document.getElementById(optionId(activeEntry))?.scrollIntoView?.({ block: "nearest" });
  }, [activeEntry]);

  const select = (entry: PaletteEntry | undefined) => {
    if (entry === undefined) return;
    onOpenChange(false);
    void navigate({ to: entry.to, search: entry.search, hash: entry.hash });
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (results.length === 0) return;
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActiveIndex((index) => (index + step + results.length) % results.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      select(activeEntry);
    }
  };

  const showGroups = query.trim() === "";

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("palette.label")}
      className="mx-auto mt-[12vh] w-[min(40rem,calc(100vw-2rem))] overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-950 p-0 text-sm text-zinc-100 shadow-[0_32px_96px_rgba(0,0,0,0.7)] ring-1 ring-white/5 backdrop:bg-black/60 backdrop:backdrop-blur-sm"
      onClose={() => onOpenChange(false)}
      onCancel={(event) => {
        event.preventDefault();
        onOpenChange(false);
      }}
      onClick={(event) => {
        // Clicks on the dialog element itself land on the backdrop area.
        if (event.target === event.currentTarget) onOpenChange(false);
      }}
    >
      {open ? (
        <>
          <div className="flex items-center gap-3 border-b border-zinc-800 px-5">
            <Search className="size-[18px] shrink-0 text-zinc-500" aria-hidden="true" />
            <input
              ref={inputRef}
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={activeEntry ? optionId(activeEntry) : undefined}
              aria-label={t("palette.label")}
              placeholder={t("palette.placeholder")}
              value={query}
              autoFocus
              className="h-14 w-full bg-transparent text-base text-zinc-100 outline-none placeholder:text-zinc-500 [&::-webkit-search-cancel-button]:hidden"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onKeyDown}
            />
            <kbd className="hidden shrink-0 rounded-md border border-zinc-800 bg-zinc-900 px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 sm:inline">Esc</kbd>
          </div>

          <ul id={listId} role="listbox" aria-label={t("palette.label")} className="max-h-[min(60vh,28rem)] overflow-y-auto overscroll-contain p-2">
            {results.length === 0 ? (
              <li role="presentation" className="flex flex-col items-center gap-2 px-3 py-12 text-center text-sm text-zinc-500">
                <Search className="size-5 text-zinc-700" aria-hidden="true" />
                {t("palette.empty")}
              </li>
            ) : null}
            {results.map((entry, index) => {
              const showHeading = showGroups && entry.group !== results[index - 1]?.group;
              const active = index === activeIndex;
              return (
                <li key={entry.id} role="presentation">
                  {showHeading ? (
                    <div role="presentation" className="px-3 pb-1.5 pt-3 text-[11px] font-medium uppercase tracking-[0.08em] text-zinc-500 first:pt-1.5">
                      {entry.group}
                    </div>
                  ) : null}
                  <div
                    id={optionId(entry)}
                    role="option"
                    aria-selected={active}
                    aria-labelledby={`${optionId(entry)}-label`}
                    aria-describedby={entry.description ? `${optionId(entry)}-description` : undefined}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 transition-colors",
                      active ? "bg-zinc-900 text-zinc-50" : "text-zinc-300"
                    )}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={() => select(entry)}
                  >
                    <PaletteEntryIcon entry={entry} active={active} />
                    <span className="min-w-0 flex-1">
                      <span id={`${optionId(entry)}-label`} className={cn("block truncate text-sm font-medium", active ? "text-zinc-50" : "text-zinc-200")}>{entry.label}</span>
                      {entry.description ? (
                        <span id={`${optionId(entry)}-description`} className="block truncate text-xs text-zinc-500">{entry.description}</span>
                      ) : null}
                    </span>
                    <CornerDownLeft
                      className={cn("size-3.5 shrink-0 text-zinc-500 transition-opacity", active ? "opacity-100" : "opacity-0")}
                      aria-hidden="true"
                    />
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="hidden items-center gap-4 border-t border-zinc-800 bg-zinc-900/40 px-5 py-2.5 text-[11px] text-zinc-500 sm:flex" aria-hidden="true">
            <span className="flex items-center gap-1.5">
              <ArrowUp className="size-3" /><ArrowDown className="size-3" /> {t("palette.navigateHint")}
            </span>
            <span className="flex items-center gap-1.5">
              <CornerDownLeft className="size-3" /> {t("palette.selectHint")}
            </span>
            <span className="flex items-center gap-1.5">
              <span className="font-mono">Esc</span> {t("palette.closeHint")}
            </span>
          </div>
        </>
      ) : null}
    </dialog>
  );
}

function PaletteEntryIcon({ entry, active }: { readonly entry: PaletteEntry; readonly active: boolean }): React.JSX.Element {
  const Icon = entry.icon;
  return (
    <span
      className={cn(
        "flex size-8 shrink-0 items-center justify-center rounded-md border transition-colors",
        active ? "border-blue-500/40 bg-blue-500/10 text-blue-300" : "border-zinc-800 bg-zinc-900/60 text-zinc-400"
      )}
    >
      {Icon ? (
        <Icon className="size-4" aria-hidden="true" />
      ) : (
        <span className="font-mono text-[11px] tabular-nums" aria-hidden="true">{String(entry.step ?? 0).padStart(2, "0")}</span>
      )}
    </span>
  );
}
