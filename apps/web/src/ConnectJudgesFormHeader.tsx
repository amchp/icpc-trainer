import { ArrowLeft, BookOpen, ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "./components/ui.js";
import type { ProviderConnectJudgeFormProps } from "./connectJudgesShared.js";

interface ConnectJudgesFormHeaderProps extends ProviderConnectJudgeFormProps {
  readonly disabled: boolean;
  readonly icon?: ReactNode;
  readonly title: string;
}

function JudgeGuideLink({ title, tutorialUrl }: {
  title: string;
  tutorialUrl?: string;
}) {
  const { t } = useTranslation("judges");
  if (!tutorialUrl) return null;

  return (
    <a
      className="flex items-center gap-2.5 rounded-md border border-blue-400/25 bg-blue-400/10 px-3 py-3 text-sm font-medium text-blue-200 transition-colors hover:bg-blue-400/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
      href={tutorialUrl}
      target="_blank"
      rel="noreferrer"
      aria-label={t("tutorialLabel", { judge: title })}
    >
      <BookOpen className="size-5 shrink-0" aria-hidden="true" />
      {t("tutorial")}
      <ExternalLink className="ml-auto size-4 shrink-0" aria-hidden="true" />
    </a>
  );
}

export function ConnectJudgesFormHeader({
  disabled,
  icon,
  onChangeProvider,
  tutorialUrl,
  title
}: ConnectJudgesFormHeaderProps): React.JSX.Element {
  const { t } = useTranslation("judges");

  return (
    <div className="grid gap-3 px-5 py-4">
      <div className="flex min-w-0 items-center gap-3">
        <Button
          type="button"
          variant="ghost"
          className="size-9 shrink-0 p-0"
          disabled={disabled}
          aria-label={t("back")}
          onClick={onChangeProvider}
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Button>
        <div className="flex min-w-0 items-center gap-2 text-sm font-medium text-zinc-100">
          {icon}
          <span className="truncate">{title}</span>
        </div>
      </div>
      <JudgeGuideLink title={title} tutorialUrl={tutorialUrl} />
    </div>
  );
}
