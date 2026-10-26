import { useNavigate } from "@tanstack/react-router";
import { ArrowDown, ArrowUp, CornerDownLeft, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths, learningGuides, protectedNavGroups } from "./appNavigation.js";
import { cn } from "./lib.js";

export interface PaletteEntry {
  readonly id: string;
  readonly label: string;
  readonly group: string;
  readonly to: string;
  readonly keywords: string;
}

export const filterPaletteEntries = (entries: readonly PaletteEntry[], query: string): PaletteEntry[] => {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (tokens.length === 0) {
    return [...entries];
  }
  return entries.filter((entry) => {
    const haystack = `${entry.label} ${entry.group} ${entry.keywords}`.toLowerCase();
    return tokens.every((token) => haystack.includes(token));
  });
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

function usePaletteEntries(): readonly PaletteEntry[] {
  const { t } = useTranslation("shell");
  const { t: resources } = useTranslation("resources");

  return useMemo(() => [
    ...protectedNavGroups(t).flatMap((group) => group.items.map((item) => ({
      id: item.to,
      label: item.label,
      group: group.label,
      to: item.to,
      keywords: item.description
    }))),
    ...learningGuides.map((guide) => ({
      id: guide.to,
      label: resources(guide.labelKey),
      group: t("palette.guidesGroup"),
      to: guide.to,
      keywords: guide.id.replaceAll("-", " ")
    })),
    { id: appPaths.judges, label: t("userMenu.judges"), group: t("palette.accountGroup"), to: appPaths.judges, keywords: "codeforces qoj" }
  ], [resources, t]);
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
    void navigate({ to: entry.to });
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

  let previousGroup: string | null = null;

  return (
    <dialog
      ref={dialogRef}
      aria-label={t("palette.label")}
      className="mx-auto mt-[12vh] w-[min(36rem,calc(100vw-2rem))] text-sm overflow-hidden rounded-xl border border-zinc-700/80 bg-zinc-950 p-0 text-zinc-100 shadow-[0_24px_80px_rgba(0,0,0,0.6)] backdrop:bg-black/70"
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
          <div className="flex items-center gap-3 border-b border-zinc-800 px-4">
            <Search className="size-4 shrink-0 text-zinc-500" aria-hidden="true" />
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
              className="h-12 w-full bg-transparent text-sm text-zinc-100 outline-none placeholder:text-zinc-500"
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveIndex(0);
              }}
              onKeyDown={onKeyDown}
            />
            <kbd className="hidden shrink-0 rounded border border-zinc-700 px-1.5 py-0.5 font-mono text-[10px] text-zinc-500 sm:inline">Esc</kbd>
          </div>

          <ul id={listId} role="listbox" aria-label={t("palette.label")} className="max-h-[min(60vh,24rem)] overflow-y-auto p-1.5">
            {results.length === 0 ? (
              <li role="presentation" className="px-3 py-8 text-center text-sm text-zinc-500">{t("palette.empty")}</li>
            ) : null}
            {results.map((entry, index) => {
              const showHeading = entry.group !== previousGroup;
              previousGroup = entry.group;
              const active = index === activeIndex;
              return (
                <li key={entry.id} role="presentation">
                  {showHeading ? (
                    <div role="presentation" className="px-3 pb-1 pt-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
                      {entry.group}
                    </div>
                  ) : null}
                  <div
                    id={optionId(entry)}
                    role="option"
                    aria-selected={active}
                    className={cn(
                      "flex cursor-pointer items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm",
                      active ? "bg-zinc-800/80 text-zinc-50" : "text-zinc-300"
                    )}
                    onMouseMove={() => setActiveIndex(index)}
                    onClick={() => select(entry)}
                  >
                    <span className="truncate">{entry.label}</span>
                    {active ? <CornerDownLeft className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" /> : null}
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="hidden items-center gap-4 border-t border-zinc-800 px-4 py-2 text-[11px] text-zinc-500 sm:flex" aria-hidden="true">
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
