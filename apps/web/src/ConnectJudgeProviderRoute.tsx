import { useVisibleAction } from "./usage.js";
import { useEffect } from "react";
import { useNavigate, useParams } from "@tanstack/react-router";

import { ConnectJudgeProviderPage } from "./ConnectJudgeProviderPage.js";
import { isConnectJudgeProvider } from "./connectJudgeProviders.js";

export function ConnectJudgeProviderRoute(): React.JSX.Element | null {
  const navigate = useNavigate();
  const { provider } = useParams({ strict: false });

  useVisibleAction(isConnectJudgeProvider(provider) ? { event: "judge_setup_opened", provider } : null, provider ?? null);
  useEffect(() => {
    if (!isConnectJudgeProvider(provider)) {
      void navigate({ to: "/connect-judges" });
    }
  }, [navigate, provider]);

  return isConnectJudgeProvider(provider)
    ? <ConnectJudgeProviderPage provider={provider} />
    : null;
}
