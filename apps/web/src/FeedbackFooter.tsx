import { Mail } from "lucide-react";
import { useTranslation } from "react-i18next";

const feedbackEmail = "icpctrainer@gmail.com";

export function FeedbackFooter(): React.JSX.Element {
  const { t } = useTranslation("shell");

  return (
    <footer className="mt-auto shrink-0 border-t border-zinc-800 bg-zinc-950/60 px-5 py-4 sm:px-8">
      <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center justify-center gap-x-2 gap-y-1 text-xs leading-5 text-zinc-500">
        <Mail className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{t("feedback.label")}</span>
        <a
          href={`mailto:${feedbackEmail}?subject=${encodeURIComponent(t("feedback.subject"))}`}
          className="break-all rounded-sm text-zinc-300 underline-offset-4 hover:text-blue-300 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
        >
          {feedbackEmail}
        </a>
      </div>
    </footer>
  );
}
