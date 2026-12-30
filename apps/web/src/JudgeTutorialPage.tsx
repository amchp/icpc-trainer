import "./i18n/registerJudgeTutorialResources.js";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, MousePointer2, X, ZoomIn } from "lucide-react";
import { useRef } from "react";
import { Trans, useTranslation } from "react-i18next";

import { appPaths, leetcodeStatusUrl } from "./appNavigation.js";
import { Card } from "./components/ui.js";

const leetcodeForm = "/connect-judges/leetcode";

// Each point is the cursor tip as a percentage of the full screenshot.
const guides = {
  qoj: [
    { key: "home", image: "home.webp", point: [80, 2.5], page: "https://qoj.ac/" },
    { key: "inspect", image: "open-inspect.png", point: [73, 92] },
    { key: "application", image: "devtools-open.png", point: [29, 42] },
    { key: "cookies", image: "application-storage.png", point: [4, 64] },
    { key: "copy", image: "values.webp", point: [31, 47.5], page: appPaths.connectQoj }
  ],
  codeforces: [
    { key: "profile", image: "profile.webp", point: [82, 5.4], page: "https://codeforces.com/" },
    { key: "settings", image: "settings.webp", point: [16.5, 23.7] },
    { key: "api", image: "api.webp", point: [18.8, 23.7] },
    { key: "addKey", image: "add.webp", point: [64.5, 35] },
    { key: "nameKey", image: "name.webp", point: [51, 24.7] },
    { key: "generate", image: "generate.webp", point: [49.7, 35], page: appPaths.connectCodeforces }
  ],
  leetcode: [
    { key: "resource", image: "resource.webp", point: [11, 38], page: "https://clist.by/settings/accounts/" },
    { key: "handle", image: "handle.webp", point: [5, 45] },
    { key: "clistKey", image: "key.webp", point: [48.9, 7.9], page: "https://clist.by/api/v4/doc/" },
    { key: "copyClistUsername", image: "clist-user.webp", point: [53.7, 13.1] },
    { key: "enterClistUsername", image: "username.webp", point: [29, 51], page: leetcodeForm },
    { key: "copyClistKey", image: "clist-key.webp", point: [70, 13.1] },
    { key: "connect", image: "connect.webp", point: [42, 60.5] }
  ],
  history: [
    { key: "statusJson", page: leetcodeStatusUrl, image: "json-selected.webp", point: [30.5, 18.4] },
    { key: "pasteJson", page: appPaths.leetcodeImport, image: "json-paste-en.webp", point: [52, 59.5],
      es: { image: "json-paste-es.webp", point: [52, 59.5] } },
    { key: "checkJson", page: "https://leetcode.com/progress/", image: "json-review-en.webp", point: [30, 88.2],
      es: { image: "json-review-es.webp", point: [37, 89.8] } }
  ]
} as const;

export function QojConnectJudgeTutorialPage() { return <JudgeTutorial judge="qoj" />; }
export function CodeforcesTutorialPage() { return <JudgeTutorial judge="codeforces" />; }
export function LeetcodeTutorialPage() { return <JudgeTutorial judge="leetcode" />; }
export function LeetcodeImportGuidePage() { return <JudgeTutorial judge="history" />; }

function Screenshot({ src, alt, point, first }: {
  src: string;
  alt: string;
  point: readonly [number, number];
  first: boolean;
}) {
  const { t } = useTranslation("judges");
  const dialog = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);

  function enlarge() {
    dialog.current?.showModal();
    const frame = viewport.current;
    if (!frame) return;
    frame.scrollLeft = frame.scrollWidth * point[0] / 100 - frame.clientWidth / 2;
    frame.scrollTop = frame.scrollHeight * point[1] / 100 - frame.clientHeight / 2;
  }

  const picture = (
    <span className="relative block">
      <img className="block w-full" src={src} alt={alt} loading={first ? "eager" : "lazy"} />
      <span aria-hidden="true" style={{ left: point[0] + "%", top: point[1] + "%" }}
        className="pointer-events-none absolute aspect-square w-[clamp(1.6rem,5%,4.5rem)] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-rose-500 bg-rose-400/15 shadow-[0_0_0_2px_white,0_0_0_7px_#f43f5e40]">
        <MousePointer2 className="absolute left-1/2 top-1/2 size-6 -translate-x-1 -translate-y-1 fill-zinc-950 text-white drop-shadow-md" />
      </span>
    </span>
  );
  return (
    <>
      <button type="button" className="group relative block w-full cursor-zoom-in overflow-hidden rounded-lg border border-zinc-700 focus-visible:ring-2 focus-visible:ring-blue-400"
        aria-label={t("tutorialPage.zoom", { alt })} onClick={enlarge}>
        {picture}
        <ZoomIn aria-hidden="true" className="absolute bottom-2 right-2 size-8 rounded-md bg-black/70 p-1.5 text-white group-hover:bg-blue-600" />
      </button>
      <dialog ref={dialog} aria-label={alt} className="m-auto w-[96vw] max-w-none rounded-lg bg-zinc-950 text-white backdrop:bg-black/85">
        <div className="flex w-full justify-end">
          <button type="button" className="flex items-center gap-2 p-3 text-sm" onClick={() => dialog.current?.close()}>
            {t("tutorialPage.close")}<X className="size-4" aria-hidden="true" />
          </button>
        </div>
        <div ref={viewport} className="max-h-[80dvh] overflow-auto">
          <div className="min-w-[68rem]">{picture}</div>
        </div>
      </dialog>
    </>
  );
}

function JudgeTutorial({ judge }: { judge: keyof typeof guides }) {
  const { t } = useTranslation("judges");
  const provider = judge === "history" ? "leetcode" : judge;
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col gap-6 px-4 py-8 text-zinc-100 sm:px-8">
      <header className="border-b border-zinc-800 pb-5">
        <Link to="/connect-judges/$provider" params={{ provider }}
          className="mb-4 inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white">
          <ArrowLeft className="size-4" aria-hidden="true" />
          {t(`tutorialPage.${judge}.back`)}
        </Link>
        <h1 className="text-2xl font-semibold">{t(`tutorialPage.${judge}.title`)}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-6 text-zinc-400">{t(`tutorialPage.${judge}.subtitle`)}</p>
      </header>
      <TutorialSteps steps={guides[judge]} provider={provider} />
    </main>
  );
}

function TutorialSteps({ steps, provider }: {
  steps: (typeof guides)[keyof typeof guides];
  provider: Exclude<keyof typeof guides, "history">;
}) {
  const { t, i18n } = useTranslation("judges");
  const linkClass = "font-medium text-blue-300 underline underline-offset-4 hover:text-blue-200";
  return (
    <ol className="grid min-w-0 gap-6">
      {steps.map((step, index) => {
        const shot = "es" in step && i18n.language.startsWith("es") ? step.es : step;
        return (
          <li key={step.key} className="min-w-0">
            <Card className="space-y-4 p-3 sm:p-5">
              <div className="flex items-start gap-3">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-blue-500/15 text-sm font-semibold text-blue-300">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <h2 className="font-semibold leading-8">{t(`tutorialPage.steps.${step.key}.title`)}</h2>
                  <p className="mt-1 text-sm leading-6 text-zinc-300 [overflow-wrap:anywhere]">
                    <Trans ns="judges" i18nKey={`tutorialPage.steps.${step.key}.description`} components={{
                      page: <a className={linkClass} href={"page" in step ? step.page : undefined} target="_blank" rel="noreferrer nofollow" />,
                      code: <code className="text-zinc-100" />,
                      kbd: <kbd className="whitespace-nowrap rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 text-xs text-zinc-100" />,
                      strong: <strong className="text-zinc-100" />
                    }} />
                  </p>
                </div>
              </div>
              <Screenshot src={`/tutorials/${provider}/${shot.image}`} point={shot.point} first={index === 0}
                alt={t(`tutorialPage.steps.${step.key}.alt`)} />
            </Card>
          </li>
        );
      })}
    </ol>
  );
}
