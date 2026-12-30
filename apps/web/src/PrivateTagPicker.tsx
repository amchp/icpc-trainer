import { Check, ChevronDown, Plus, Search, X } from "lucide-react";
import { createContext, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Input } from "./components/ui.js";
import { compareText } from "./i18n/format.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { cn } from "./lib.js";

export const PrivateTagOptions = createContext<readonly string[]>([]);
const maxTags = 20;

export function PrivateTagPicker({ selected, onChange }: {
  selected: string[];
  onChange: (tags: string[]) => void;
}) {
  const { t } = useTranslation("training");
  const { locale } = useLocale();
  const tags = useContext(PrivateTagOptions);
  const options = useMemo(() => [...new Set([...tags, ...selected])]
    .filter(tag => tag.length <= 50)
    .sort((a, b) => compareText(a, b, locale)), [tags, selected, locale]);
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [index, setIndex] = useState(0);
  const term = search.trim().toLowerCase();
  const matches = options.filter(tag => tag.toLowerCase().includes(term));
  // Enter should pick "trees" before "segment trees" for an exact search.
  const exact = matches.findIndex(tag => tag.toLowerCase() === term);
  if (exact > 0) matches.unshift(...matches.splice(exact, 1));
  const custom = term && !term.includes(",") && exact < 0 ? search.trim() : undefined;
  if (custom) matches.push(custom);
  const active = open && matches[index] ? `${id}-${index}` : undefined;
  const full = selected.length >= maxTags;

  useEffect(() => {
    if (active) document.getElementById(active)?.scrollIntoView?.({ block: "nearest" });
  }, [active, search]);

  function reset() {
    setSearch("");
    setIndex(0);
  }

  function close() {
    setOpen(false);
    reset();
  }

  function toggle(tag: string) {
    if (selected.includes(tag)) onChange(selected.filter(item => item !== tag));
    else if (!full) onChange([...selected, tag]);
    reset();
  }

  return (
    <div className="grid min-w-0 gap-1.5">
      <label htmlFor={id} className="text-xs font-medium text-zinc-300">{t("private.tags")}</label>
      <div className="relative">
        <Search className="pointer-events-none absolute top-3 left-3 size-4 text-zinc-500" />
        <Input ref={input} id={id} role="combobox" autoComplete="off" aria-autocomplete="list"
          aria-expanded={open} aria-controls={open ? id + "-list" : undefined} aria-activedescendant={active}
          className="px-9" placeholder={t("private.searchTags")} maxLength={50} value={search}
          onClick={() => setOpen(true)}
          onFocus={() => setOpen(true)}
          onBlur={close}
          onChange={event => { setSearch(event.target.value); setIndex(0); setOpen(true); }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "Escape" && open) {
              event.preventDefault();
              event.stopPropagation();
              close();
            } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
              event.preventDefault();
              const step = event.key === "ArrowDown" ? 1 : -1;
              if (open && matches.length) setIndex((index + step + matches.length) % matches.length);
              setOpen(true);
            } else if (event.key === "Enter" && open) {
              event.preventDefault();
              const tag = matches[index];
              if (tag) toggle(tag);
            }
          }} />
        <button type="button" tabIndex={-1} aria-label={t("private.toggleTags")} aria-expanded={open}
          className="absolute inset-y-0 right-0 grid w-10 place-items-center text-zinc-400 hover:text-zinc-100"
          onMouseDown={event => event.preventDefault()}
          onClick={() => {
            if (open) close();
            else { input.current?.focus(); setOpen(true); }
          }}>
          <ChevronDown className={cn("size-4", open && "rotate-180")} />
        </button>
        {open && (
          <ul id={id + "-list"} role="listbox" aria-label={t("private.tags")} aria-multiselectable="true"
            className="absolute inset-x-0 bottom-full z-10 mb-1 max-h-[min(13rem,32dvh)] overflow-y-auto overscroll-contain rounded-lg border border-zinc-700 bg-zinc-950 p-1 shadow-xl"
            onMouseDown={event => event.preventDefault()}>
            {matches.map((tag, i) => {
              const checked = selected.includes(tag);
              const disabled = full && !checked;
              return (
                <li key={tag} id={`${id}-${i}`} role="option" aria-selected={checked} aria-disabled={disabled}
                  className={cn("flex cursor-pointer items-center gap-2 rounded-md px-2 py-2 text-sm break-all hover:bg-zinc-800",
                    i === index && "bg-zinc-800", checked && "text-blue-300", disabled && "cursor-default opacity-50")}
                  onClick={() => { if (!disabled) toggle(tag); }}>
                  {tag === custom ? <Plus className="size-4 shrink-0" /> :
                    <span className="grid size-4 shrink-0 place-items-center rounded border border-zinc-600">
                      {checked && <Check className="size-3.5" />}
                    </span>}
                  {tag === custom ? t("private.createTag", { tag }) : tag}
                </li>
              );
            })}
            {!matches.length && <li role="presentation" className="p-2 text-sm text-zinc-400">{t("private.noTags")}</li>}
          </ul>
        )}
      </div>
      {selected.length > 0 && <div className="flex flex-wrap gap-1.5">
        {selected.map(tag => (
          <button key={tag} type="button" aria-label={t("private.removeTag", { tag })}
            className="inline-flex max-w-full items-center gap-1 rounded-md bg-blue-500/15 px-2 py-1 text-xs break-all text-blue-200 hover:bg-blue-500/25"
            onClick={() => toggle(tag)}>{tag}<X className="size-3 shrink-0" /></button>
        ))}
      </div>}
      {full && <p role="status" className="text-xs text-zinc-400">{t("private.tagLimit")}</p>}
    </div>
  );
}
