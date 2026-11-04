import { Outlet } from "@tanstack/react-router";

import { LanguageButton } from "./i18n/LanguageButton.js";
import { FeedbackFooter } from "./FeedbackFooter.js";

export function StandaloneLayout(): React.JSX.Element {
  return (
    <div className="relative flex min-h-screen flex-col text-zinc-100 [&>main]:min-h-0 [&>main]:flex-1">
      <LanguageButton className="absolute right-5 top-5 z-50 sm:right-8 sm:top-8" />
      <Outlet />
      <FeedbackFooter />
    </div>
  );
}
