import type { JournalEntry } from "@icpc-trainer/api";
import { JOURNAL_REASONS, type JournalReason } from "@icpc-trainer/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, UserRound, Users, X } from "lucide-react";
import { useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Textarea } from "./components/ui.js";
import { cn } from "./lib.js";
import PrivateTagPicker from "./PrivateTagPicker.js";
import { queryKeys } from "./queryKeys.js";
import { trpc } from "./trpc.js";

export interface JournalProblem {
  id: number;
  displayProblemName: string;
  problemLink: string;
  contestName: string | null;
}

interface Props {
  problems: readonly JournalProblem[];
  tagOptions: readonly string[];
  onClose: () => void;
}

export default function ProblemJournalDialog({ problems, tagOptions, onClose }: Props) {
  // Keep the original table order even as saved entries leave the filtered results.
  const [index, setIndex] = useState(0);
  const problem = problems[index]!;
  const reviewing = problems.length > 1;
  const last = index === problems.length - 1;
  const advance = () => {
    if (last) onClose();
    else setIndex(index + 1);
  };
  const { t } = useTranslation("training");
  const { t: common } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const entry = useQuery({
    queryKey: queryKeys.journalEntry(problem.id),
    queryFn: ({ signal }) => trpc.problemJournal.read.query(problem.id, { signal }),
    retry: false,
    gcTime: 0
  });
  const save = useMutation({
    mutationFn: (value: JournalEntry | null) =>
      trpc.problemJournal.save.mutate({ problemId: problem.id, entry: value }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: queryKeys.journal });
      advance();
    },
    gcTime: 0
  });

  useLayoutEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  useLayoutEffect(() => {
    if (index > 0) {
      dialog.current!.scrollTop = 0;
      dialog.current!.focus();
    }
  }, [index]);

  return (
    <dialog ref={dialog} aria-labelledby="journal-heading" className="ph-no-capture ph-mask m-auto max-h-[90dvh] w-[min(34rem,94vw)] overflow-y-auto overscroll-contain rounded-xl border border-zinc-700 bg-zinc-900 text-sm text-zinc-100 shadow-xl backdrop:bg-black/65"
      onCancel={event => { event.preventDefault(); if (!save.isPending) onClose(); }}>
      <header className="flex items-center justify-between gap-3 border-b border-zinc-800 px-5 py-4">
        <div className="min-w-0 flex-1" aria-live="polite">
          <h2 className="break-words text-lg font-semibold" id="journal-heading">
            <a href={problem.problemLink} target="_blank" rel="noreferrer"
              className="underline-offset-2 transition-colors hover:text-blue-300 hover:underline focus-visible:outline-2 focus-visible:outline-blue-400">
              {problem.displayProblemName}
            </a>
          </h2>
          <p className="mt-0.5 truncate text-xs text-zinc-400">{problem.contestName}</p>
        </div>
        {reviewing && <span className="shrink-0 text-xs tabular-nums text-zinc-400" role="status">
          {t("journal.progress", { position: index + 1, total: problems.length })}
        </span>}
        <Button variant="ghost" aria-label={common("close")} disabled={save.isPending} onClick={onClose} className="size-8 p-0"><X className="size-4" /></Button>
      </header>
      {entry.isPending ? <p className="p-5" role="status">{common("loading")}</p> :
        entry.isError && !entry.data ? (
          <div role="alert" className="flex flex-wrap items-center gap-2 p-5">
            <span className="mr-auto">{t("journal.loadError")}</span>
            {reviewing && <Button variant="ghost" onClick={advance}>{t("journal.skip")}</Button>}
            <Button variant="secondary" onClick={() => void entry.refetch()}>{common("retry")}</Button>
          </div>
        ) : (
          <JournalForm key={problem.id} initial={entry.data ?? null} tagOptions={tagOptions}
            dismiss={reviewing ? () => { save.reset(); advance(); } : onClose}
            dismissLabel={reviewing ? t("journal.skip") : common("cancel")}
            saveLabel={!last ? t("journal.saveNext") : reviewing ? t("journal.finish") : common("save")}
            pending={save.isPending} failed={save.isError} onSave={save.mutate} />
        )}
    </dialog>
  );
}

function JournalForm({ dismiss, dismissLabel, saveLabel, initial, tagOptions, pending, failed, onSave }: {
  tagOptions: readonly string[];
  dismiss: () => void;
  dismissLabel: string;
  saveLabel: string;
  initial: JournalEntry | null;
  pending: boolean;
  failed: boolean;
  onSave: (entry: JournalEntry | null) => void;
}) {
  const { t } = useTranslation("training");
  const { t: common } = useTranslation("common");
  const [context, setContext] = useState<JournalEntry["context"]>(initial?.context ?? "solo");
  const [reasons, setReasons] = useState<JournalReason[]>(initial?.reasons ?? []);
  const toggleReason = (key: JournalReason) => {
    setReasons(current => {
      if (current.includes(key)) return current.filter(item => item !== key);
      if (key === "smooth") return [key];
      return [...current.filter(item => item !== "smooth"), key];
    });
  };
  const [tags, setTags] = useState(initial?.tags ?? []);
  const [note, setNote] = useState(initial?.note ?? "");
  const [deleting, setDeleting] = useState(false);
  const choice = (selected: boolean) => cn(
    "flex items-center justify-center gap-1.5 rounded-md border px-2 py-2 text-xs font-medium focus-visible:outline-2 focus-visible:outline-blue-400",
    selected ? "border-blue-400 bg-blue-400/10 text-blue-200" : "border-zinc-700 hover:border-zinc-500"
  );
  return (
    <form className="p-4 sm:p-5" onSubmit={event => {
      event.preventDefault();
      if (reasons.length && !pending && !deleting) onSave({ reasons, context, tags, note });
    }}>
      <fieldset disabled={pending} className="min-w-0 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <span className="font-medium">{t("journal.practice")}</span>
          <div className="flex gap-1" role="group" aria-label={t("journal.practice")}>
            {(["solo", "team"] as const).map(mode => {
              const Icon = mode === "solo" ? UserRound : Users;
              return <button key={mode} type="button" aria-pressed={context === mode} className={choice(context === mode)}
                onClick={() => setContext(mode)}><Icon className="size-4" />{t(`journal.${mode}`)}</button>;
            })}
          </div>
        </div>
        <fieldset>
          <legend className="mb-2 font-medium">
            {t("journal.solved")} <span className="text-xs font-normal text-zinc-400">{t("journal.multiple")}</span>
          </legend>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {JOURNAL_REASONS.filter(key => key !== "smooth").map(key => (
              <label key={key} className={cn(choice(reasons.includes(key)),
                "min-h-11 cursor-pointer touch-manipulation justify-start gap-2 has-focus-visible:ring-2 has-focus-visible:ring-blue-400")}>
                <input type="checkbox" checked={reasons.includes(key)} onChange={() => toggleReason(key)}
                  className="size-4 shrink-0 accent-blue-500" />
                {t(`journal.reasons.${key}`)}
              </label>
            ))}
          </div>
          <button type="button" aria-pressed={reasons.includes("smooth")}
            className={cn(choice(reasons.includes("smooth")), "mt-3 min-h-11 w-full touch-manipulation")}
            onClick={() => toggleReason("smooth")}>{t("journal.reasons.smooth")}</button>
        </fieldset>
        <PrivateTagPicker tags={tagOptions} selected={tags} onChange={setTags} />
        <details open={!!initial?.note}>
          <summary className="cursor-pointer text-zinc-300">{t("journal.note")}</summary>
          <Textarea className="mt-2" aria-label={t("journal.note")} maxLength={280} value={note} onChange={event => setNote(event.target.value)} />
        </details>
        {failed && <p role="alert" className="text-red-300">{t("journal.saveError")}</p>}
        <div className="flex flex-wrap items-center gap-2 border-t border-zinc-800 pt-3">
          {deleting ? <>
            <span className="mr-auto">{t("journal.confirm")}</span>
            <Button type="button" variant="ghost" onClick={() => setDeleting(false)}>{common("cancel")}</Button>
            <Button type="button" variant="secondary" className="text-red-300" onClick={() => onSave(null)}>{t("journal.delete")}</Button>
          </> : <>
            <span className="mr-auto flex items-center gap-1 text-xs text-zinc-400"><Lock className="size-3" />{t("journal.private")}</span>
            {initial && <Button type="button" variant="ghost" className="text-red-300" onClick={() => setDeleting(true)}>{common("remove")}</Button>}
            <Button type="button" variant="ghost" onClick={dismiss}>{dismissLabel}</Button>
            <Button type="submit" disabled={!reasons.length}>{saveLabel}</Button>
          </>}
        </div>
      </fieldset>
    </form>
  );
}
