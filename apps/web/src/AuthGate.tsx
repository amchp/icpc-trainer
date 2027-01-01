import { UsageProvider } from "./UsageProvider.js";
import { SignIn, useAuth } from "@clerk/clerk-react";
import { APP_NAME } from "@icpc-trainer/shared";
import { useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { ConnectedJudgesProvider } from "./ConnectedJudgesContext.js";
import { FeedbackFooter } from "./FeedbackFooter.js";
import { SyncProvider } from "./SyncContext.js";
import { appHistory } from "./appHistory.js";
import { getFirstUserRedirectUrl, isAnimationsPath, isResourcesPath } from "./firstUserFlow.js";
import { AuthenticatedLocaleSync } from "./i18n/AuthenticatedLocaleSync.js";
import { LanguageButton } from "./i18n/LanguageButton.js";
import { clearAuthenticatedQueryCache } from "./queryKeys.js";
import { setAuthToken } from "./trpc.js";
import { FriendSubmissionSyncProvider } from "./useFriendSubmissionSync.js";

function AuthenticatedProviders({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const { t } = useTranslation("shell");
  const { getToken, sessionId, userId } = useAuth();
  const queryClient = useQueryClient();
  const [readyAuthScope, setReadyAuthScope] = useState<string | null>(null);
  const authScope = `${userId ?? "anonymous"}:${sessionId ?? "no-session"}`;

  useEffect(() => {
    let cancelled = false;
    let timeout: ReturnType<typeof setTimeout> | undefined;

    const waitForToken = async (): Promise<void> => {
      const token = await getToken();
      if (cancelled) {
        return;
      }

      if (token !== null) {
        setAuthToken(token, getToken);
        setReadyAuthScope(authScope);
        return;
      }

      timeout = setTimeout(() => {
        void waitForToken();
      }, 100);
    };

    clearAuthenticatedQueryCache(queryClient);
    setReadyAuthScope(null);
    void waitForToken();

    return () => {
      cancelled = true;
      if (timeout !== undefined) {
        clearTimeout(timeout);
      }
      setAuthToken(null);
      clearAuthenticatedQueryCache(queryClient);
    };
  }, [authScope, getToken, queryClient]);

  if (readyAuthScope !== authScope) {
    return (
      <main className="grid min-h-screen place-items-center px-5 py-8 text-zinc-100 sm:px-8">
        <div className="rounded-lg border border-zinc-800 bg-zinc-950 px-4 py-3 text-sm text-zinc-400">
          {t("preparingSession")}
        </div>
      </main>
    );
  }

  return (
    <Fragment key={authScope}>
      <AuthenticatedLocaleSync>
        <ConnectedJudgesProvider>
          <SyncProvider>
            <FriendSubmissionSyncProvider><UsageProvider>{children}</UsageProvider></FriendSubmissionSyncProvider>
          </SyncProvider>
        </ConnectedJudgesProvider>
      </AuthenticatedLocaleSync>
    </Fragment>
  );
}

const subscribeToLocation = (onChange: () => void): (() => void) => appHistory.subscribe(onChange);
const locationSnapshot = (): string => appHistory.location.href;

export function AuthGate({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const { t } = useTranslation("shell");
  useSyncExternalStore(subscribeToLocation, locationSnapshot);
  const { isSignedIn } = useAuth();
  const isPublicPage = isResourcesPath(appHistory.location.pathname) || isAnimationsPath(appHistory.location.pathname);

  if (isSignedIn) {
    return <AuthenticatedProviders>{children}</AuthenticatedProviders>;
  }

  if (isPublicPage) {
    return <>{children}</>;
  }

  const firstUserRedirectUrl = getFirstUserRedirectUrl(appHistory.location);

  return (
    <div className="relative flex min-h-screen flex-col text-zinc-100">
      <main className="grid flex-1 place-items-center px-5 py-8 sm:px-8">
        <LanguageButton className="absolute right-5 top-5 sm:right-8 sm:top-8" />
        <section className="grid w-full max-w-md gap-5">
          <div className="flex items-center justify-center gap-2">
            <img src="/icpc_trainer.png" alt="" className="size-9 object-contain" />
            <span className="text-sm font-semibold text-zinc-100">{APP_NAME}</span>
          </div>
          <nav className="flex justify-center gap-5 text-sm text-blue-300">
            <a href="/resources">{t("nav.resources")}</a>
            <a href="/animations">{t("nav.animations")}</a>
          </nav>
          <SignIn
            routing="hash"
            signUpForceRedirectUrl={firstUserRedirectUrl}
            fallbackRedirectUrl={firstUserRedirectUrl}
          />
        </section>
      </main>
      <FeedbackFooter />
    </div>
  );
}
