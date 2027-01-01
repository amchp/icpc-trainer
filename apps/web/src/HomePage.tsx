import { Link } from "@tanstack/react-router";
import { ArrowUpRight, BookOpen, Search, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button } from "./components/ui.js";
import { filterPaletteEntries, usePaletteEntries, type PaletteEntry } from "./CommandPalette.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { useLeetcodeStatus } from "./useLeetcode.js";
import { useProblemIntent } from "./useProblemIntent.js";

const menuColumns = [["practice"], ["contests", "learn"], ["community", "account"]] as const;

export function HomePage(): React.JSX.Element {
  const { t } = useTranslation("shell");
  const { t: commonT } = useTranslation("common");
  const { hasConnectedJudge, status, refresh } = useConnectedJudges();
  const [retrying, setRetrying] = useState(false);
  const problemIntent = useProblemIntent();
  const leetcode = useLeetcodeStatus();
  const needsSetup = status === "ready" && !hasConnectedJudge && !leetcode.isPending && (!leetcode.data || leetcode.data.expired);
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const results = useRef<HTMLElement>(null);
  const entries = usePaletteEntries();
  const searching = query.trim().length > 0;
  const matches = searching ? filterPaletteEntries(entries, query) : [];
  const headings = {
    practice: t("groups.practice"),
    contests: t("sections.contestsLabel"),
    learn: t("groups.learn"),
    community: t("groups.community"),
    account: t("palette.accountGroup")
  };

  const clear = () => {
    setQuery("");
    input.current?.focus();
  };

  function renderLink({ id, to, search, hash, label, description, icon: Icon = BookOpen }: PaletteEntry) {
    const setup = needsSetup && id === appPaths.judges && t("home.connectJudge").toLowerCase().startsWith(query.trim().toLowerCase());
    return (
      <Link
        key={id}
        data-compact={!searching ? "" : undefined}
        to={setup ? appPaths.connectJudges : to}
        search={search}
        hash={hash}
        {...(to === appPaths.findProblems ? problemIntent : {})}
        aria-labelledby={`home-${id}-title`}
        aria-describedby={`home-${id}-description`}
        className="group flex min-h-11 items-start gap-2 rounded-lg px-1 py-3 md:gap-3 hover:bg-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 lg:px-2"
      >
        <Icon className="mt-0.5 size-4 shrink-0 text-blue-300" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span id={`home-${id}-title`} className="block text-sm font-semibold text-zinc-100">
            {setup ? t("home.connectJudge") : label}
          </span>
          <span id={`home-${id}-description`} className="mt-0.5 block text-[13px] leading-5 text-zinc-400 group-data-[compact]:max-md:sr-only">
            {setup ? t("home.noJudgeSubtitle") : description}
          </span>
        </span>
        <ArrowUpRight className="mt-0.5 size-3.5 shrink-0 text-zinc-500 group-hover:text-blue-300 group-data-[compact]:max-md:hidden" aria-hidden="true" />
      </Link>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-6 sm:px-8 sm:py-10">
      <h1 className="text-2xl font-semibold tracking-tight text-zinc-100 sm:text-3xl">{t("home.title")}</h1>
      <div className="mt-4 flex items-center gap-3 sm:mt-6 rounded-xl border border-zinc-700 bg-zinc-900/70 px-4 text-zinc-400 focus-within:border-blue-400 focus-within:ring-2 focus-within:ring-blue-400/20">
        <Search className="size-5 shrink-0 text-blue-300" aria-hidden="true" />
        <input
          ref={input}
          type="search"
          enterKeyHint="go"
          value={query}
          aria-label={t("palette.label")}
          placeholder={t("home.placeholder")}
          className="h-13 min-w-0 flex-1 bg-transparent text-base text-zinc-100 outline-none placeholder:text-zinc-400 [&::-webkit-search-cancel-button]:hidden"
          onChange={event => setQuery(event.target.value)}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape") clear();
            if ((event.key === "Enter" && searching) || event.key === "ArrowDown") {
              event.preventDefault();
              const first = results.current?.querySelector("a");
              if (event.key === "Enter") first?.click();
              else first?.focus();
            }
          }}
        />
        {query && (
          <button type="button" aria-label={t("home.clear")} onClick={clear} className="rounded-md p-2 hover:text-white focus-visible:ring-2 focus-visible:ring-blue-400">
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <nav
        ref={results}
        aria-label={t("home.activitiesLabel")}
        className="mt-6 sm:mt-8"
        onKeyDown={event => {
          if (event.key === "Escape") clear();
          if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
          event.preventDefault();
          const links = Array.from(event.currentTarget.querySelectorAll("a"));
          const index = links.findIndex(link => link === event.target);
          const next = index + (event.key === "ArrowDown" ? 1 : -1);
          (links[next] ?? input.current)?.focus();
        }}
      >
        {searching ? (
          <div className="grid gap-x-6 sm:grid-cols-2">
            {matches.map(renderLink)}
            {!matches.length && <p role="status" className="col-span-full py-6 text-center text-sm text-zinc-400">{t("palette.empty")}</p>}
          </div>
        ) : (
          <div className="grid gap-4 md:grid-cols-3 md:gap-6 lg:gap-9">
            {menuColumns.map(column => (
              <div key={column[0]} className="space-y-4 md:space-y-6">
                {column.map(section => (
                  <section key={section} aria-labelledby={`home-${section}`}>
                    <h2 id={`home-${section}`} className="mb-1 border-b border-zinc-800 px-1 pb-2 text-sm font-semibold text-zinc-300">
                      {headings[section]}
                    </h2>
                    <div className="grid grid-cols-2 gap-x-3 md:grid-cols-1">
                      {entries.filter(entry => entry.section === section).map(renderLink)}
                    </div>
                  </section>
                ))}
              </div>
            ))}
          </div>
        )}
      </nav>

      {status === "error" && (
        <div className="mt-5 flex flex-wrap items-center gap-3 text-sm text-zinc-400">
          <span role="alert">{t("home.connectionError")}</span>
          <Button variant="secondary" disabled={retrying} onClick={() => {
            setRetrying(true);
            void refresh().catch(() => undefined).finally(() => setRetrying(false));
          }}>
            {commonT("retry")}
          </Button>
        </div>
      )}
    </main>
  );
}
