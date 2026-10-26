import { Check, ChevronDown } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { DropdownContent, DropdownItem, DropdownTrigger } from "./components/ui.js";

export interface FilterSelectOption<TValue extends string> {
  readonly value: TValue;
  readonly label: string;
}

/** Single-choice filter dropdown, styled to sit inside a FilterField chip. */
export function FilterSelectMenu<TValue extends string>({ value, options, onChange, triggerLabel, menuLabel }: {
  readonly value: TValue;
  readonly options: readonly FilterSelectOption<TValue>[];
  readonly onChange: (value: TValue) => void;
  readonly triggerLabel: string;
  readonly menuLabel: string;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusTrigger = () => rootRef.current?.querySelector<HTMLButtonElement>('[aria-haspopup="menu"]')?.focus();
  const selected = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    rootRef.current?.querySelector<HTMLButtonElement>('[role="menuitemradio"][aria-checked="true"]')?.focus();
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !rootRef.current?.contains(event.target)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setOpen(false); focusTrigger(); }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  return <div ref={rootRef} className="relative">
    <DropdownTrigger aria-label={triggerLabel} aria-haspopup="menu" aria-expanded={open}
      onClick={() => setOpen((current) => !current)}
      onKeyDown={(event) => { if (event.key === "ArrowDown") { event.preventDefault(); setOpen(true); } }}>
      <span className="min-w-0 flex-1 truncate text-left">{selected?.label}</span>
      <ChevronDown className="size-3.5 shrink-0 text-zinc-500" aria-hidden="true" />
    </DropdownTrigger>
    {open ? <DropdownContent role="menu" aria-label={menuLabel} align="start" className="w-48"
      onKeyDown={(event) => {
        const items = [...(rootRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]') ?? [])];
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const index = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : event.key === "ArrowDown" ? (current + 1) % items.length : event.key === "ArrowUp" ? (current - 1 + items.length) % items.length : undefined;
        if (index !== undefined) { event.preventDefault(); items[index]?.focus(); }
        if (event.key === "Tab") setOpen(false);
      }}>
      {options.map((option) => <DropdownItem key={option.value} role="menuitemradio" aria-checked={value === option.value}
        onClick={() => { onChange(option.value); setOpen(false); focusTrigger(); }}>
        <span className="flex size-4 shrink-0 items-center justify-center text-blue-300">{value === option.value ? <Check className="size-4" aria-hidden="true" /> : null}</span>
        {option.label}
      </DropdownItem>)}
    </DropdownContent> : null}
  </div>;
}
