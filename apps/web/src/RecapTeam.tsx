import type { RecapMember } from "@icpc-trainer/api";
import { Users, X } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { appPaths } from "./appNavigation.js";
import { Button } from "./components/ui.js";
import { JudgeDisplay } from "./JudgeDisplay.js";

export function readTeam(owner: number): number[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem("recap:team:" + owner) ?? "[]");
    return Array.isArray(saved) ? saved.filter(Number.isSafeInteger) : [];
  } catch { return []; }
}

export function RecapTeam({ owner, members, selected, onSave }: {
  owner: number; members: RecapMember[]; selected: number[]; onSave: (ids: number[]) => void;
}) {
  const { t } = useTranslation("recap");
  const { t: common } = useTranslation("common");
  const dialog = useRef<HTMLDialogElement>(null);
  const [draft, setDraft] = useState(selected);
  return <>
    <Button variant="secondary" aria-label={t("choose")} onClick={() => {
      setDraft(selected);
      dialog.current?.showModal();
    }}><Users size={16} />{t("team")} · {selected.length}</Button>
    <dialog ref={dialog} aria-labelledby="team-heading"
      className="m-auto max-h-[90dvh] w-[min(26rem,94vw)] overflow-y-auto rounded-xl border border-zinc-700 bg-zinc-900 p-5 text-sm text-zinc-100 shadow-xl backdrop:bg-black/65">
      <div className="flex items-center justify-between">
        <h2 id="team-heading" className="text-lg font-semibold">{t("choose")}</h2>
        <Button variant="ghost" aria-label={common("close")} onClick={() => dialog.current?.close()}><X size={16} /></Button>
      </div>
      <p className="mt-1 text-zinc-400">{t("teamHint")}</p>
      <div className="max-h-[48dvh] overflow-y-auto">
        {(["profile", "friend"] as const).map(role => {
          const group = members.filter(m => m.role === role);
          return group.length > 0 && <fieldset key={role} className="mt-4">
            <legend className="mb-1 text-xs font-medium text-zinc-400">{t(role === "profile" ? "profiles" : "friends")}</legend>
            {group.map(m => <label key={m.id} className="flex items-center gap-2 rounded-md px-2 py-2 hover:bg-zinc-800">
              <input type="checkbox" className="size-4 accent-blue-500" checked={draft.includes(m.id)}
                disabled={draft.length >= 100 && !draft.includes(m.id)}
                onChange={e => setDraft(e.target.checked ? [...draft, m.id] : draft.filter(id => id !== m.id))} />
              <JudgeDisplay judge={m.judge} /><span className="break-all">{m.handle}</span>
            </label>)}
          </fieldset>;
        })}
      </div>
      <div className="mt-5 flex items-center justify-between gap-2">
        <a className="text-blue-300 hover:underline" href={appPaths.friends}>{t("manage")}</a>
        <Button disabled={!draft.length} onClick={() => {
          try { localStorage.setItem("recap:team:" + owner, JSON.stringify(draft)); } catch { /* Session only. */ }
          onSave(draft);
          dialog.current?.close();
        }}>{t("done")}</Button>
      </div>
    </dialog>
  </>;
}
