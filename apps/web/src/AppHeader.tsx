import { APP_LOCALES, APP_NAME } from "@icpc-trainer/shared";
import { UserButton, useAuth } from "@clerk/clerk-react";
import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { Gavel, Languages, Search } from "lucide-react";
import { useCallback, useState } from "react";
import { useTranslation } from "react-i18next";

import { PublicHeader } from "./PublicHeader.js";

import { appPaths, protectedNavGroups, type NavGroupId } from "./appNavigation.js";
import { CommandPalette, isMacPlatform, useCommandPaletteShortcut } from "./CommandPalette.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { MobileTabBar } from "./MobileTabBar.js";
import { NavGroupMenu } from "./NavGroupMenu.js";
import { SyncButton } from "./SyncButton.js";

export function AppHeader(): React.JSX.Element {
  const { isSignedIn } = useAuth();
  return isSignedIn ? <AuthenticatedHeader /> : <PublicHeader />;
}

function AuthenticatedHeader(): React.JSX.Element {
  const { t } = useTranslation("shell");
  const navigate = useNavigate();
  const { locale, selectLocale } = useLocale();
  const pathname = useRouterState({ select: (state) => state.location.pathname });
  const [openGroupId, setOpenGroupId] = useState<NavGroupId | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const openPalette = useCallback(() => {
    setOpenGroupId(null);
    setPaletteOpen(true);
  }, []);
  useCommandPaletteShortcut(openPalette);
  const groups = protectedNavGroups(t);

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
              className="hidden h-8 items-center gap-2 rounded-full border border-zinc-800 bg-zinc-950 pl-3 pr-1.5 text-xs text-zinc-400 transition-colors hover:border-zinc-700 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 lg:inline-flex"
              onClick={openPalette}
            >
              <Search className="size-3.5" aria-hidden="true" />
              <span className="pr-4 text-xs">{t("palette.open")}</span>
              <kbd className="rounded-full border border-zinc-700 bg-zinc-900 px-1.5 py-px font-mono text-[10px] text-zinc-400">
                {isMacPlatform() ? "⌘K" : "Ctrl K"}
              </kbd>
            </button>
            <SyncButton />
            <UserButton>
              <UserButton.MenuItems>
                <UserButton.Action
                  label={t("userMenu.judges")}
                  labelIcon={<Gavel className="size-4" />}
                  onClick={() => void navigate({ to: appPaths.judges })}
                />
                <UserButton.Action
                  label={t("userMenu.switchLanguage")}
                  labelIcon={<Languages className="size-4" />}
                  onClick={() => selectLocale(locale === APP_LOCALES.Spanish ? APP_LOCALES.English : APP_LOCALES.Spanish)}
                />
              </UserButton.MenuItems>
            </UserButton>
          </div>
        </div>
      </header>
      {/* Kept outside the header: its backdrop-blur would become the containing block for fixed children. */}
      <MobileTabBar
        groups={groups}
        pathname={pathname}
        onOpenPalette={openPalette}
      />
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </>
  );
}
