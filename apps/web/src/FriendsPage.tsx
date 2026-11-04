import { ConnectJudgePrompt } from "./ConnectJudgePrompt.js";
import { useConnectedJudges } from "./ConnectedJudgesContext.js";
import { useTranslation } from "react-i18next";

import { FriendSubmissionSyncPanel } from "./FriendSubmissionSyncPanel.js";
import { FriendsRoster } from "./FriendsRoster.js";
import { useFriendSubmissionSync } from "./useFriendSubmissionSync.js";

export function FriendsPage(): React.JSX.Element {
  const { t } = useTranslation("roster");
  const { hasConnectedJudge, status } = useConnectedJudges();
  const friendSubmissionSync = useFriendSubmissionSync();

  return (
    <main className="mx-auto w-full max-w-6xl px-5 py-8 sm:px-8">
      <section className="mb-6">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t("friendsTitle")}</h1>
          <p className="mt-1 text-sm text-zinc-500">{t("friendsSubtitle")}</p>
        </div>
      </section>

      {status === "ready" && !hasConnectedJudge ? <ConnectJudgePrompt feature="friends" className="mb-6" /> : null}

      <FriendSubmissionSyncPanel states={friendSubmissionSync.states} />

      <FriendsRoster />
    </main>
  );
}
