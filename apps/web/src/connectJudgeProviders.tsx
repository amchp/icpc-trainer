import "./i18n/registerJudgeSetupResources.js";
import type { JudgeDisplayId } from "./JudgeDisplay.js";
import { LeetcodeConnection } from "./LeetcodeConnection.js";
import type { ComponentType } from "react";

import { appPaths } from "./appNavigation.js";
import { CodeforcesConnectJudgeForm } from "./CodeforcesConnectJudgeForm.js";
import type { ProviderConnectJudgeFormProps } from "./connectJudgesShared.js";
import { QojConnectJudgeForm } from "./QojConnectJudgeForm.js";

export interface ConnectJudgeProviderConfig {
  readonly id: JudgeDisplayId;
  readonly name: string;
  readonly Form: ComponentType<ProviderConnectJudgeFormProps>;
  readonly tutorialUrl?: string;
}

export const connectJudgeProviders: readonly ConnectJudgeProviderConfig[] = [
  {
    id: "codeforces",
    name: "Codeforces",
    Form: CodeforcesConnectJudgeForm,
    tutorialUrl: appPaths.connectCodeforcesTutorial
  },
  {
    id: "qoj",
    name: "QOJ",
    Form: QojConnectJudgeForm,
    tutorialUrl: appPaths.connectQojTutorial
  },
  {
    id: "leetcode",
    name: "LeetCode · CLIST",
    Form: LeetcodeConnection,
    tutorialUrl: appPaths.connectLeetcodeTutorial
  }
];

export const connectJudgeProviderById = new Map(
  connectJudgeProviders.map((provider) => [provider.id, provider])
);

export const isConnectJudgeProvider = (value: string | undefined): value is JudgeDisplayId =>
  value !== undefined && connectJudgeProviderById.has(value as JudgeDisplayId);
