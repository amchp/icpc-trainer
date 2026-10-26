import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { cn } from "./lib.js";
import { filterChipClassName } from "./TableFilterBar.js";

export function RatingRangeFilter({
  minRating,
  maxRating,
  onMinRatingChange,
  onMaxRatingChange,
  resetKey,
}: {
  readonly minRating?: number;
  readonly maxRating?: number;
  readonly onMinRatingChange: (value: number | undefined) => void;
  readonly onMaxRatingChange: (value: number | undefined) => void;
  readonly resetKey: number;
}): React.JSX.Element {
  const { t } = useTranslation("training");
  const { t: problemsT } = useTranslation("findProblems");
  const hintId = useId();

  return (
    <fieldset className={cn(filterChipClassName, "relative pr-1")}>
      <legend className="sr-only">{t("ratingRange")}</legend>
      <p id={hintId} className="sr-only">
        {t("ratingHelp")}
      </p>
      <span aria-hidden="true" className="shrink-0 pr-1 text-xs text-zinc-500">
        {t("rating")}
      </span>
      <RatingField
        label={problemsT("minRating")}
        value={minRating}
        onChange={onMinRatingChange}
        hintId={hintId}
        resetKey={resetKey}
        placeholder={t("minPlaceholder")}
      />
      <span aria-hidden="true" className="text-xs text-zinc-600">–</span>
      <RatingField
        label={problemsT("maxRating")}
        placeholder={t("maxPlaceholder")}
        value={maxRating}
        onChange={onMaxRatingChange}
        hintId={hintId}
        resetKey={resetKey}
      />
    </fieldset>
  );
}

function RatingField({
  label,
  value,
  onChange,
  hintId,
  resetKey,
  placeholder,
}: {
  readonly label: string;
  readonly placeholder: string;
  readonly value?: number;
  readonly onChange: (value: number | undefined) => void;
  readonly hintId: string;
  readonly resetKey: number;
}): React.JSX.Element {
  const { t } = useTranslation("training");
  const id = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState(value?.toString() ?? "");
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    setDraft(value?.toString() ?? "");
    setInvalid(false);
  }, [value, resetKey]);

  const commit = (): void => {
    const text = draft.trim();
    const next = text === "" ? undefined : Number(text);
    if (text !== "" && (!/^\d+$/.test(text) || !Number.isSafeInteger(next))) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    setDraft(next?.toString() ?? "");
    if (next !== value) onChange(next);
  };

  return (
    <div className="relative">
      <label htmlFor={id} className="sr-only">
        {label}
      </label>
      <input
        ref={inputRef}
        id={id}
        type="text"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        placeholder={placeholder}
        title={t("ratingHelp")}
        value={draft}
        aria-invalid={invalid || undefined}
        aria-describedby={invalid ? `${hintId} ${id}-error` : hintId}
        className={cn(
          "h-[38px] w-[4.25rem] rounded-md bg-transparent px-1.5 text-sm tabular-nums text-zinc-100 outline-none placeholder:text-zinc-600 focus-visible:bg-zinc-900 aria-invalid:text-red-300",
          draft !== "" && "pr-6",
        )}
        onChange={(event) => {
          setDraft(event.target.value);
          setInvalid(false);
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            commit();
          }
          if (event.key === "Escape") {
            setDraft(value?.toString() ?? "");
            setInvalid(false);
          }
        }}
      />
      {draft !== "" ? (
        <button
          type="button"
          aria-label={t("clearRating", { label })}
          className="absolute right-0.5 top-1/2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded text-zinc-500 hover:bg-zinc-800 hover:text-zinc-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            setDraft("");
            setInvalid(false);
            onChange(undefined);
            inputRef.current?.focus();
          }}
        >
          <X className="size-3" aria-hidden="true" />
        </button>
      ) : null}
      {invalid ? (
        <p
          id={`${id}-error`}
          role="alert"
          className="absolute left-0 top-full z-20 mt-2 w-56 rounded-md border border-red-500/30 bg-zinc-950 px-2.5 py-1.5 text-xs text-red-300 shadow-lg"
        >
          {t("invalidRating")}
        </p>
      ) : null}
    </div>
  );
}
