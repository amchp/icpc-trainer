import { useWindowVirtualizer } from "@tanstack/react-virtual";
import { memo, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "./lib.js";

interface VirtualRow {
  readonly index: number;
  readonly start: number;
}

interface GridRowProps<TRow> {
  readonly row: TRow;
  readonly index: number;
  readonly top: number;
  readonly gridTemplateColumns: string;
  readonly showRowNumbers: boolean;
  readonly measureElement: ((node: HTMLDivElement | null) => void) | undefined;
  readonly renderCells: (row: TRow, index: number) => readonly ReactNode[];
}

function GridRow<TRow>({
  row, index, top, gridTemplateColumns, showRowNumbers, measureElement, renderCells
}: GridRowProps<TRow>): React.JSX.Element {
  const { t } = useTranslation("common");
  return (
    <div
      ref={measureElement ? (node) => measureElement(node) : undefined}
      data-index={index}
      role="row"
      className="absolute left-0 top-0 grid w-full items-center border-b border-zinc-800/70 transition-colors hover:bg-zinc-900/50"
      style={{ gridTemplateColumns, transform: `translateY(${top}px)` }}
    >
      {showRowNumbers ? (
        <div
          role="cell"
          aria-label={t("table.positionNumber", { number: index + 1 })}
          className="px-3 py-3 font-mono text-xs tabular-nums text-zinc-600"
        >
          {index + 1}
        </div>
      ) : null}
      {renderCells(row, index).map((cell, cellIndex) => (
        <div key={cellIndex} role="cell" className="min-w-0 px-3 py-3 text-zinc-300">
          {cell}
        </div>
      ))}
    </div>
  );
}

const MemoizedGridRow = memo(GridRow) as typeof GridRow;

export function VirtualGridTable<TRow>({
  rows,
  estimateSize,
  getRowKey,
  gridTemplateColumns,
  headerGroups,
  minWidthClassName,
  renderCells,
  showRowNumbers = true
}: {
  readonly rows: Pick<readonly TRow[], "length" | "at">;
  readonly estimateSize: number;
  readonly getRowKey: (row: TRow, index: number) => string;
  readonly gridTemplateColumns: string;
  readonly headerGroups: readonly (readonly ReactNode[])[];
  readonly minWidthClassName: string;
  readonly renderCells: (row: TRow, index: number) => readonly ReactNode[];
  readonly showRowNumbers?: boolean;
}): React.JSX.Element {
  const { t } = useTranslation("common");
  const tableContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollMargin = tableContainerRef.current?.offsetTop ?? 0;
  const shouldVirtualizeRows =
    typeof navigator !== "undefined" && !navigator.userAgent.toLowerCase().includes("jsdom");
  const rowVirtualizer = useWindowVirtualizer({
    count: rows.length,
    estimateSize: () => estimateSize,
    overscan: 12,
    scrollMargin,
    enabled: shouldVirtualizeRows,
    initialRect: {
      width: 1000,
      height: 640
    }
  });
  const virtualRows: readonly VirtualRow[] = shouldVirtualizeRows
    ? rowVirtualizer.getVirtualItems()
    : Array.from({ length: rows.length }, (_, index) => ({
        index,
        start: index * estimateSize
      }));
  const virtualizedHeight = shouldVirtualizeRows
    ? rowVirtualizer.getTotalSize()
    : rows.length * estimateSize;

  return (
    <div ref={tableContainerRef} className="overflow-x-auto border-t border-zinc-800">
      <div role="table" className={cn(minWidthClassName, "text-sm")}>
        <div role="rowgroup" className="sticky top-0 z-10 bg-zinc-900">
          {headerGroups.map((headers, headerGroupIndex) => (
            <div
              key={headerGroupIndex}
              role="row"
              className="grid items-center border-b border-zinc-800"
              style={{ gridTemplateColumns }}
            >
              {showRowNumbers ? (
                <div
                  role="columnheader"
                  aria-label={t("table.position")}
                  className="px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-zinc-500"
                >
                  #
                </div>
              ) : null}
              {headers.map((header, headerIndex) => (
                <div
                  key={headerIndex}
                  role="columnheader"
                  className="px-3 py-2.5 text-left text-[11px] font-medium uppercase tracking-wide text-zinc-500"
                >
                  {header}
                </div>
              ))}
            </div>
          ))}
        </div>

        <div
          role="rowgroup"
          className="relative"
          style={{ height: `${virtualizedHeight}px` }}
        >
          {virtualRows.map((virtualRow) => {
            const row = rows.at(virtualRow.index);
            if (row === undefined) {
              return null;
            }

            return (
              <MemoizedGridRow
                key={getRowKey(row, virtualRow.index)}
                row={row}
                index={virtualRow.index}
                top={virtualRow.start - scrollMargin}
                gridTemplateColumns={gridTemplateColumns}
                showRowNumbers={showRowNumbers}
                measureElement={shouldVirtualizeRows ? rowVirtualizer.measureElement : undefined}
                renderCells={renderCells}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
