import { Outlet } from "@tanstack/react-router";

import { AppHeader } from "./AppHeader.js";
import { FeedbackFooter } from "./FeedbackFooter.js";

export function ResourcesLayout(): React.JSX.Element {
  return (
    <div className="flex min-h-screen flex-col pb-16 text-zinc-100 lg:pb-0">
      <AppHeader />
      <Outlet />
      <FeedbackFooter />
    </div>
  );
}
