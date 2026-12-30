import type { JudgeDisplayId } from "./JudgeDisplay.js";
import { useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { connectJudgeProviderById } from "./connectJudgeProviders.js";

export function ConnectJudgeProviderPage({
  provider
}: {
  readonly provider: JudgeDisplayId;
}): React.JSX.Element {
  const { t } = useTranslation("judges");
  const navigate = useNavigate();
  const config = connectJudgeProviderById.get(provider);

  if (config === undefined) {
    return (
      <main className="flex min-h-screen items-center justify-center px-5 py-8 text-zinc-100 sm:px-8" />
    );
  }

  const Form = config.Form;

  return (
    <main className="flex min-h-screen items-center justify-center px-5 py-8 text-zinc-100 sm:px-8">
      <section className="mx-auto flex w-full max-w-2xl flex-col gap-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-normal">{t("connectTitle")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{provider === "leetcode" ? t("clistFlow") : t("saveCredentials", { judge: config.name })}</p>
        </div>

        <Form
          onChangeProvider={() => void navigate({ to: "/connect-judges" })}
          tutorialUrl={config.tutorialUrl}
        />
      </section>
    </main>
  );
}
