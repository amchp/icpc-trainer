import { Link, Outlet } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";

import { AppHeader } from "./AppHeader.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { FeedbackFooter } from "./FeedbackFooter.js";
import { SyncPanel } from "./SyncPanel.js";
import { useSync } from "./SyncContext.js";

export function ProtectedLayout(): React.JSX.Element {
  const sync = useSync();
  const { credentialStatus, status } = useConnectedJudges();
  const { t } = useTranslation("judges");

  return (
    <div className="flex min-h-screen flex-col pb-16 text-zinc-100 lg:pb-0">
      <AppHeader />
      {status === "ready" && credentialStatus.qoj.expiredAt ? (
        <div role="alert" className="border-b border-amber-400/25 bg-amber-400/10 px-5 py-3 text-center text-sm text-amber-100">
          {t("qojExpired")}{" "}
          <Link to="/connect-judges/$provider" params={{ provider: "qoj" }} className="font-medium underline underline-offset-4">
            {t("reconnectQoj")}
          </Link>
        </div>
      ) : null}
      {sync.status === "running" ? (
        <section className="mx-auto w-full max-w-6xl px-5 pt-6 sm:px-8">
          <SyncPanel />
        </section>
      ) : null}
      <Outlet />
      <FeedbackFooter />
    </div>
  );
}
