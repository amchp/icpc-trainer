import { APP_LOCALES, APP_NAME } from "@icpc-trainer/shared";
import { UserButton, useAuth } from "@clerk/clerk-react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Gavel, Search } from "lucide-react";
import { lazy, Suspense, useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { PublicHeader } from "./PublicHeader.js";

import { appPaths, protectedNavGroups, type NavGroupId } from "./appNavigation.js";
import { isMacPlatform, useCommandPaletteShortcut } from "./useCommandPaletteShortcut.js";
import { LocaleFlag } from "./i18n/LocaleFlag.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { MobileTabBar } from "./MobileTabBar.js";
import { NavGroupMenu } from "./NavGroupMenu.js";
import { SyncButton } from "./SyncButton.js";

const CommandPalette = lazy(async () => ({ default: (await import("./CommandPalette.js")).CommandPalette }));

export function AppHeader(): React.JSX.Element {
  const { isSignedIn } = useAuth();
  return isSignedIn ? <AuthenticatedHeader /> : <PublicHeader />;
}

function AuthenticatedHeader(): React.JSX.Element {
  const { t } = useTranslation("shell");
  const navigate = useNavigate();
  const { locale, selectLocale } = useLocale();
  const pathname = useRouterState({
    select: ({ location }) => location.pathname === appPaths.findProblems && location.search?.participation === "participated"
      ? appPaths.upsolving
      : location.pathname
  });
  const [openGroupId, setOpenGroupId] = useState<NavGroupId | null>(null);
  // Load on first use, then keep the dialog mounted so closing restores focus.
  const [paletteOpen, setPaletteOpen] = useState<boolean>();
  const openPalette = useCallback(() => {
    setOpenGroupId(null);
    setPaletteOpen(true);
  }, []);
  useCommandPaletteShortcut(openPalette);
  const groups = protectedNavGroups(t);
  const nextLocale = locale === APP_LOCALES.Spanish ? APP_LOCALES.English : APP_LOCALES.Spanish;

  return (
    <>
      <header className="relative z-40 border-b border-zinc-800 bg-zinc-950/80 px-5 backdrop-blur sm:px-8">
        <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-4">
          <Link to={appPaths.root} className="flex min-w-0 items-center gap-2 text-zinc-100">
            <img src="/icpc_trainer.png" alt="" className="size-8 shrink-0 object-contain" />
            <span className="hidden truncate text-sm font-semibold sm:inline">{APP_NAME}</span>
          </Link>

          <nav aria-label={t("primaryNavigation")} className="hidden items-center gap-1 lg:flex">
            {groups.map((group) => (
              <NavGroupMenu
                key={group.id}
                group={group}
                pathname={pathname}
                open={openGroupId === group.id}
                onOpenChange={(open) => setOpenGroupId((current) => (open ? group.id : current === group.id ? null : current))}
              />
            ))}
          </nav>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              aria-label={t("palette.open")}
              className="hidden h-8 w-56 shrink-0 items-center gap-2 rounded-md border border-zinc-800 bg-zinc-900/60 px-2.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 lg:inline-flex"
              onClick={openPalette}
            >
              <Search className="size-3.5" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate text-left text-xs">{t("palette.open")}</span>
              <kbd className="shrink-0 whitespace-nowrap font-sans text-[11px] tracking-wide text-zinc-500">
                {isMacPlatform() ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>
            <SyncButton />
            {/* Clerk captures custom menu actions when mounting the button. */}
            <UserButton key={locale}>
              <UserButton.MenuItems>
                <UserButton.Action
                  label={t("userMenu.judges")}
                  labelIcon={<Gavel className="size-4" />}
                  onClick={() => void navigate({ to: appPaths.judges })}
                />
                <UserButton.Action
                  label={t("userMenu.switchLanguage")}
                  labelIcon={<LocaleFlag locale={nextLocale} />}
                  onClick={() => selectLocale(nextLocale)}
                />
              </UserButton.MenuItems>
            </UserButton>
            <Link
              to={appPaths.root}
              aria-label={t("siteHelp")}
              title={t("siteHelp")}
              aria-current={pathname === appPaths.root ? "page" : undefined}
              onClick={() => {
                setOpenGroupId(null);
                setPaletteOpen(false);
              }}
              className="inline-flex size-8 shrink-0 items-center justify-center rounded-full border border-zinc-700 text-sm font-medium text-zinc-300 hover:border-blue-400 hover:text-blue-300 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <span aria-hidden="true">?</span>
            </Link>
          </div>
        </div>
      </header>
      {/* Kept outside the header: its backdrop-blur would become the containing block for fixed children. */}
      <MobileTabBar
        groups={groups}
        pathname={pathname}
        onOpenPalette={openPalette}
      />
      {paletteOpen !== undefined && (
        <Suspense fallback={null}>
          <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
        </Suspense>
      )}
    </>
  );
}
