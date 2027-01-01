import { Link } from "@tanstack/react-router";
import {
  BookOpen,
  CalendarClock,
  ChartNoAxesColumn,
  CalendarDays,
  ChevronDown,
  Compass,
  Crosshair,
  ListRestart,
  Repeat2,
  Sparkles,
  Trophy,
  UserPlus,
  Users,
  type LucideIcon
} from "lucide-react";
import { useEffect, useRef } from "react";

import { appPaths, isGroupActive, isPathActive, navDestination, type NavGroup, type NavItem } from "./appNavigation.js";
import { DropdownContent } from "./components/ui.js";
import { useProblemIntent } from "./useProblemIntent.js";
import { cn } from "./lib.js";

export const navIcons: Record<string, LucideIcon> = {
  [appPaths.findProblems]: Crosshair,
  [appPaths.revisits]: Repeat2,
  [appPaths.upsolving]: ListRestart,
  [appPaths.contestFinder]: Compass,
  [appPaths.contests]: CalendarClock,
  [appPaths.weakTopics]: ChartNoAxesColumn,
  [appPaths.recap]: CalendarDays,
  [appPaths.resources]: BookOpen,
  [appPaths.animations]: Sparkles,
  [appPaths.profiles]: Users,
  [appPaths.friends]: UserPlus,
  [appPaths.leaderboard]: Trophy
};

export const navTriggerClassName =
  "inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400";

export function NavItemLink({
  item,
  pathname,
  role,
  onNavigate,
  className
}: {
  readonly item: NavItem;
  readonly pathname: string;
  readonly role?: "menuitem";
  readonly onNavigate?: () => void;
  readonly className?: string;
}): React.JSX.Element {
  const problemIntent = useProblemIntent();
  const active = isPathActive(pathname, item.activePaths);
  const Icon = navIcons[item.to];
  const destination = navDestination(item.to);

  return (
    <Link
      {...destination}
      activeOptions={{ exact: true }}
      {...(destination.to === appPaths.findProblems && !active ? problemIntent : {})}
      role={role}
      aria-current={active ? "page" : undefined}
      onClick={onNavigate}
      className={cn(
        "group/item flex items-start gap-3 rounded-lg px-3 py-2.5 outline-none transition-colors hover:bg-zinc-900 focus-visible:bg-zinc-900",
        active && "bg-zinc-900",
        className
      )}
    >
      {Icon ? (
        <span
          className={cn(
            "mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md border transition-colors",
            active
              ? "border-blue-500/40 bg-blue-500/10 text-blue-300"
              : "border-zinc-800 bg-zinc-900/60 text-zinc-400 group-hover/item:text-zinc-200"
          )}
        >
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-medium", active ? "text-zinc-50" : "text-zinc-200")}>{item.label}</span>
        <span className="mt-0.5 block text-xs leading-5 text-zinc-500">{item.description}</span>
      </span>
    </Link>
  );
}

export function NavGroupMenu({
  group,
  pathname,
  open,
  onOpenChange
}: {
  readonly group: NavGroup;
  readonly pathname: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}): React.JSX.Element {
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const focusFirstOnOpen = useRef(false);
  const openedByHover = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);
  const active = isGroupActive(pathname, group);

  const menuItems = (): HTMLElement[] =>
    Array.from(wrapperRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? []);

  const cancelHoverClose = () => {
    window.clearTimeout(closeTimer.current);
    closeTimer.current = undefined;
  };

  useEffect(() => {
    if (!open) {
      openedByHover.current = false;
    }
  }, [open]);

  useEffect(() => cancelHoverClose, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    if (focusFirstOnOpen.current) {
      focusFirstOnOpen.current = false;
      menuItems()[0]?.focus();
    }

    const closeOnOutsidePointer = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && wrapperRef.current?.contains(target)) {
        return;
      }
      onOpenChange(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onOpenChange(false);
        triggerRef.current?.focus();
      }
    };

    document.addEventListener("pointerdown", closeOnOutsidePointer);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOnOutsidePointer);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [open, onOpenChange]);

  const moveFocus = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") {
      return;
    }
    event.preventDefault();
    const items = menuItems();
    const current = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === "ArrowDown" ? 1 : -1;
    items[(current + step + items.length) % items.length]?.focus();
  };

  return (
    <div
      ref={wrapperRef}
      className="relative"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") {
          return;
        }
        cancelHoverClose();
        if (!open) {
          openedByHover.current = true;
          onOpenChange(true);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse" || !openedByHover.current) {
          return;
        }
        // The grace period lets the pointer cross the gap between trigger and menu.
        closeTimer.current = window.setTimeout(() => onOpenChange(false), 150);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        data-active={active ? "true" : undefined}
        className={cn(
          navTriggerClassName,
          active || open ? "bg-zinc-900/80 text-zinc-100" : "text-zinc-300 hover:bg-zinc-900 hover:text-zinc-100"
        )}
        onClick={() => {
          // A click after hover-opening pins the menu instead of closing it.
          if (open && openedByHover.current) {
            openedByHover.current = false;
            return;
          }
          onOpenChange(!open);
        }}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            if (open) {
              menuItems()[0]?.focus();
            } else {
              focusFirstOnOpen.current = true;
              onOpenChange(true);
            }
          }
        }}
      >
        <span className="text-sm font-medium">{group.label}</span>
        <ChevronDown
          className={cn("size-3.5 text-zinc-500 transition-transform", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <DropdownContent align="start" heightLimit="viewport" role="menu" aria-label={group.label} className="w-80 p-1.5" onKeyDown={moveFocus}>
          {group.items.map((item) => (
            <NavItemLink
              key={item.to}
              item={item}
              role="menuitem"
              pathname={pathname}
              onNavigate={() => onOpenChange(false)}
            />
          ))}
        </DropdownContent>
      ) : null}
    </div>
  );
}
