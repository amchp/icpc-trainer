import { CalendarDays, Check, ChevronDown, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "./components/ui.js";
import { useLocale } from "./i18n/LocaleProvider.js";
import { dateInput, dayStart, weekStart } from "./recapModel.js";

export const firstWeek = new Date(2000, 0, 3).getTime();

export function RecapWeekPicker({ week, now, onChoose }: {
  week: number; now: number; onChoose: (start: number) => void;
}) {
  const { locale } = useLocale();
  const { t } = useTranslation("recap");
  const [open, setOpen] = useState(false);
  const format = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", year: "numeric" });
  const label = (start: number) => format.formatRange(start, dayStart(start, 6));
  return <>
    <Button variant="secondary" className="h-8 gap-1.5 px-2 text-xs min-[380px]:text-sm" aria-haspopup="dialog"
      aria-label={t("jump")} aria-describedby="week-range" value={dateInput(week)}
      onClick={() => setOpen(true)}>
      <CalendarDays size={15} className="shrink-0 text-blue-300" />
      <span id="week-range" aria-live="polite">{label(week)}</span><ChevronDown size={14} />
    </Button>
    {open && <WeekDialog week={week} now={now} label={label} onClose={() => setOpen(false)}
      onChoose={day => { setOpen(false); onChoose(day); }} />}
  </>;
}

function WeekDialog({ week, now, label, onClose, onChoose }: {
  week: number; now: number; label: (start: number) => string; onClose: () => void; onChoose: (start: number) => void;
}) {
  const { locale } = useLocale();
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const [month, setMonth] = useState(new Date(week));
  const year = month.getFullYear();
  const today = new Date(now);
  const monthName = new Intl.DateTimeFormat(locale, { month: "long" });
  const start = weekStart(new Date(year, month.getMonth(), 1).getTime());
  const end = new Date(year, month.getMonth() + 1, 1).getTime();
  const weeks = Array.from({ length: 6 }, (_, i) => dayStart(start, 7 * i))
    .filter(day => day >= firstWeek && day < end && day <= now);

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  return <dialog ref={dialog} onCancel={onClose} aria-labelledby="week-title"
    className="m-auto w-[min(23rem,94vw)] rounded-xl border border-zinc-700 bg-zinc-900 p-4 text-zinc-100 backdrop:bg-black/65">
    <div className="mb-3 flex items-center justify-between">
      <h2 id="week-title" className="font-semibold">{t("jump")}</h2>
      <Button variant="ghost" aria-label={common("close")} className="size-8 p-0" onClick={onClose}><X size={16} /></Button>
    </div>
    <div className="mb-2 flex gap-2 text-sm">
      <select className="h-10 flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-2" aria-label={t("month")}
        value={month.getMonth()} onChange={e => setMonth(new Date(year, Number(e.target.value), 1))}>
        {Array.from({ length: 12 }, (_, i) => <option key={i} value={i} disabled={new Date(year, i, 1) > today}>
          {monthName.format(new Date(year, i, 1))}
        </option>)}
      </select>
      <select className="rounded-md border border-zinc-700 bg-zinc-950 px-2" aria-label={t("year")} value={year}
        onChange={e => {
          const next = Number(e.target.value);
          setMonth(new Date(next, next === today.getFullYear() ? Math.min(today.getMonth(), month.getMonth()) : month.getMonth(), 1));
        }}>
        {Array.from({ length: today.getFullYear() - 1999 }, (_, i) => <option key={i}>{today.getFullYear() - i}</option>)}
      </select>
    </div>
    {weeks.map(day => <Button key={day} variant="ghost" aria-pressed={day === week}
      className="h-11 w-full justify-between aria-pressed:bg-blue-400/10 aria-pressed:text-blue-300"
      onClick={() => onChoose(day)}>
      {label(day)}{day === week && <Check size={16} />}
    </Button>)}
  </dialog>;
}
