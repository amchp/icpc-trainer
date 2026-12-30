import { MIN_UPSOLVING_TEAMS } from "@icpc-trainer/shared";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import type { CombinedProblemRow } from "./combinedTrainingModel.js";
import { Button } from "./components/ui.js";
import { useLocale } from "./i18n/LocaleProvider.js";

export default function PracticeScoreDialog({ row, onClose }: {
  readonly row: CombinedProblemRow;
  readonly onClose: () => void;
}) {
  const { t } = useTranslation("training");
  const { locale } = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  if (!row.practice) return null;
  const { level, score, fit, gap, width, bonus, solved, participants, comparison, upsolving } = row.practice;
  const decimal = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  return (
    <dialog
      ref={dialog}
      aria-labelledby="practice-title"
      className="m-auto max-h-[90vh] w-[calc(100%_-_2rem)] max-w-lg overflow-auto rounded-xl border border-zinc-700 bg-zinc-950 p-5 text-sm leading-6 text-zinc-300 shadow-2xl backdrop:bg-black/75"
      onClose={onClose}
    >
      <h2 id="practice-title" className="break-words text-lg font-semibold text-zinc-100">
        {t("practice.title", { problem: row.displayProblemName })}
      </h2>
      <p className="mt-3 font-medium tabular-nums text-blue-300">
        {t("practice.total", { score: Math.round(score), fit: decimal.format(fit), bonus: decimal.format(bonus),
          upsolving: decimal.format(upsolving) })}
      </p>
      {comparison ? (
        <p className="mt-3">{t("practice.upsolving", comparison)}</p>
      ) : row.inUpsolving && row.status !== "solved" && (
        <p className="mt-3 text-zinc-400">{t("practice.noUpsolving", { minimum: MIN_UPSOLVING_TEAMS })}</p>
      )}
      <p className="mt-3">{t("practice.target", { level: level.rating, target: level.rating + 100, rating: row.rating })}</p>
      <p className="mt-2">{t("practice.fit", { gap, width })}</p>
      <p className="mt-2">{participants < 3 ? t("practice.noBonus") :
        t("practice.bonus", { solved, participants, fit: decimal.format(fit) })}</p>
      <p className="mt-2 text-zinc-400">{t("practice.window")}</p>
      <details className="mt-4 border-t border-zinc-800 pt-3">
        <summary className="cursor-pointer font-medium text-zinc-100">{t("practice.method")}</summary>
        <p className="mt-2">{t(`practice.${level.source}`, { seed: level.seed, contests: level.contests })}</p>
        {level.source === "contests" && <p className="mt-2">{t("practice.update")}</p>}
        <p className="mt-2 text-zinc-400">{t("practice.scope")}</p>
      </details>
      <form method="dialog" className="mt-4 flex justify-end">
        <Button type="submit" variant="secondary">{t("practice.close")}</Button>
      </form>
    </dialog>
  );
}
