import { Outlet } from "@tanstack/react-router";

import { AppHeader } from "./AppHeader.js";

export function ResourcesLayout(): React.JSX.Element {
  return (
    <div className="min-h-screen pb-16 text-zinc-100 lg:pb-0">
      <AppHeader />
      <Outlet />
    </div>
  );
}
