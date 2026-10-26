import type { ReactNode } from "react";
import { Search, RotateCcw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Button, Input } from "./components/ui.js";
import { formatNumber } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { cn } from "./lib.js";

export function TableFilterBar({
  searchQuery,
  onSearchChange,
  searchLabel,
  searchPlaceholder,
  children,
  actions,
  count,
  itemName,
  pluralItemName,
  onReset,
}: {
  readonly searchQuery: string;
  readonly onSearchChange: (value: string) => void;
  readonly searchLabel: string;
  readonly searchPlaceholder: string;
  readonly children: ReactNode;
  readonly actions?: ReactNode;
  readonly count: number;
  readonly itemName: string;
  readonly pluralItemName: string;
  readonly onReset: () => void;
}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { locale } = useLocale();
  const formattedCount = formatNumber(count, locale);
  const countLabel = count === 1 ? itemName : pluralItemName;
  return (
    <div className="min-w-0 space-y-3 p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <label className="relative min-w-0 flex-1 basis-56">
          <span className="sr-only">{searchLabel}</span>
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-zinc-500"
            aria-hidden="true"
          />
          <Input
            type="search"
            className="pl-9"
            value={searchQuery}
            placeholder={searchPlaceholder}
            onChange={(event) => onSearchChange(event.target.value)}
          />
        </label>
        {actions}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {children}
        <div className="ml-auto flex items-center gap-1 pl-2">
          <p
            aria-label={`${formattedCount} ${countLabel}`}
            className="whitespace-nowrap text-xs text-zinc-500"
          >
            <span className="font-medium tabular-nums text-zinc-200">
              {formattedCount}
            </span>{" "}
            {countLabel}
          </p>
          <span aria-hidden="true" className="mx-1 h-4 w-px bg-zinc-800" />
          <Button
            type="button"
            variant="ghost"
            className="h-8 px-2 text-xs text-zinc-400"
            onClick={onReset}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {t("reset")}
          </Button>
        </div>
      </div>
    </div>
  );
}

/** Shared chip shell: a muted label followed by its control, e.g. "Judge  All judges ▾". */
export const filterChipClassName =
  "flex h-10 min-w-0 max-w-full items-center rounded-lg border border-zinc-800 bg-zinc-950 pl-3 transition-colors hover:border-zinc-700 focus-within:border-zinc-600";

export function FilterField({
  label,
  className,
  children,
}: {
  readonly label: string;
  /** Fixed width, so picking a longer option never shifts the filters after it. */
  readonly className: string;
  readonly children: ReactNode;
}): React.JSX.Element {
  return (
    <div
      className={cn(
        filterChipClassName,
        "shrink-0 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-blue-400 [&_button[aria-haspopup]]:focus-visible:ring-0 [&_button[aria-haspopup]]:h-[38px] [&_button[aria-haspopup]]:w-full [&_button[aria-haspopup]]:min-w-0 [&_button[aria-haspopup]]:gap-2 [&_button[aria-haspopup]]:rounded-l-none [&_button[aria-haspopup]]:border-0 [&_button[aria-haspopup]]:bg-transparent [&_button[aria-haspopup]]:pl-2 [&_button[aria-haspopup]]:pr-2.5 [&_button[aria-haspopup]]:text-[13px] [&_button[aria-haspopup]]:hover:bg-transparent [&_button[aria-haspopup]>span]:truncate",
        className,
      )}
    >
      <span className="shrink-0 text-xs text-zinc-500">{label}</span>
      <div className="relative min-w-0 flex-1">{children}</div>
    </div>
  );
}

