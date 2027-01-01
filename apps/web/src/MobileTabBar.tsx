import { Link } from "@tanstack/react-router";
import { BookOpen, ChevronRight, Gavel, Search, Target, UserRound, Users, type LucideIcon } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths, isGroupActive, isPathActive, type NavGroup, type NavGroupId } from "./appNavigation.js";
import { LanguageButton } from "./i18n/LanguageButton.js";
import { cn } from "./lib.js";
import { NavItemLink } from "./NavGroupMenu.js";

type TabId = NavGroupId | "me";

const tabIcons: Record<TabId, LucideIcon> = {
  practice: Target,
  learn: BookOpen,
  community: Users,
  me: UserRound
};

const sheetRowClassName =
  "flex w-full items-center gap-3 rounded-lg px-3 py-3 text-left text-sm font-medium text-zinc-200 outline-none transition-colors hover:bg-zinc-900 focus-visible:bg-zinc-900";

export function MobileTabBar({
  groups,
  pathname,
  onOpenPalette
}: {
  readonly groups: readonly NavGroup[];
  readonly pathname: string;
  readonly onOpenPalette: () => void;
}): React.JSX.Element {
  const { t } = useTranslation(["shell", "common"]);
  const [openTab, setOpenTab] = useState<TabId | null>(null);
  const openGroup = groups.find((group) => group.id === openTab);
  const close = () => setOpenTab(null);

  useEffect(() => {
    if (openTab === null) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenTab(null);
    };
    document.addEventListener("keydown", closeOnEscape);
    return () => document.removeEventListener("keydown", closeOnEscape);
  }, [openTab]);

  // Close the sheet whenever navigation happens from anywhere, e.g. browser back.
  useEffect(() => {
    setOpenTab(null);
  }, [pathname]);

  const tabs: readonly { readonly id: TabId; readonly label: string; readonly active: boolean }[] = [
    ...groups.map((group) => ({ id: group.id, label: group.label, active: isGroupActive(pathname, group) })),
    { id: "me", label: t("shell:groups.me"), active: isPathActive(pathname, [appPaths.judges]) }
  ];

  return (
    <div className="lg:hidden">
      {openTab !== null ? (
        <>
          <button
            type="button"
            aria-label={t("common:close")}
            className="fixed inset-0 z-30 bg-black/50 backdrop-blur-[1px]"
            onClick={close}
          />
          <div
            role="dialog"
            aria-label={openGroup?.label ?? t("shell:groups.me")}
            className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 mx-2 max-h-[calc(100dvh-4rem-env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain rounded-t-2xl border border-b-0 border-zinc-800 bg-zinc-950 p-2 shadow-[0_-16px_48px_rgba(0,0,0,0.45)]"
          >
            <div aria-hidden="true" className="mx-auto mb-1.5 mt-0.5 h-1 w-9 rounded-full bg-zinc-800" />
            <p className="px-3 pb-1 pt-1 font-mono text-[10px] uppercase tracking-[0.14em] text-zinc-500">
              {openGroup?.label ?? t("shell:groups.me")}
            </p>
            {openGroup ? (
              <div className="grid">
                {openGroup.items.map((item) => (
                  <NavItemLink
                    key={item.to}
                    item={item}
                    pathname={pathname}
                    onNavigate={close}
                  />
                ))}
              </div>
            ) : (
              <div className="grid gap-1">
                <button
                  type="button"
                  className={sheetRowClassName}
                  onClick={() => {
                    close();
                    onOpenPalette();
                  }}
                >
                  <Search className="size-4 text-zinc-400" aria-hidden="true" />
                  <span className="flex-1 text-sm font-medium">{t("shell:palette.open")}</span>
                </button>
                <Link to={appPaths.judges} className={sheetRowClassName} onClick={close}>
                  <Gavel className="size-4 text-zinc-400" aria-hidden="true" />
                  <span className="flex-1">{t("shell:userMenu.judges")}</span>
                  <ChevronRight className="size-4 text-zinc-600" aria-hidden="true" />
                </Link>
                <div className="px-3 pb-1 pt-2">
                  <LanguageButton className="relative" fullWidth />
                </div>
              </div>
            )}
          </div>
        </>
      ) : null}

      <nav
        aria-label={t("shell:mobileNavigation")}
        className="fixed inset-x-0 bottom-0 z-40 border-t border-zinc-800 bg-zinc-950/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        <div className="mx-auto grid h-14 max-w-md grid-cols-4">
          {tabs.map((tab) => {
            const Icon = tabIcons[tab.id];
            const expanded = openTab === tab.id;
            const highlighted = expanded || (openTab === null && tab.active);
            return (
              <button
                key={tab.id}
                type="button"
                aria-expanded={expanded}
                aria-haspopup="dialog"
                className={cn(
                  "relative flex flex-col items-center justify-center gap-1 text-[11px] font-medium outline-none transition-colors focus-visible:text-zinc-100",
                  highlighted ? "text-blue-300" : "text-zinc-400 hover:text-zinc-200"
                )}
                onClick={() => setOpenTab((current) => (current === tab.id ? null : tab.id))}
              >
                {tab.active ? (
                  <span aria-hidden="true" className="absolute inset-x-6 top-0 h-0.5 rounded-full bg-blue-400" />
                ) : null}
                <Icon className="size-5" aria-hidden="true" />
                <span className="text-[11px] font-medium">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
