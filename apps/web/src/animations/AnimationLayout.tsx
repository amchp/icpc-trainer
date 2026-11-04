import { Outlet, useLocation } from "@tanstack/react-router";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";

import { AppHeader } from "../AppHeader.js";
import { FeedbackFooter } from "../FeedbackFooter.js";

const PresentationContext = createContext<{
  presenting: boolean;
  setPresenting: (value: boolean) => void;
} | null>(null);

export function AnimationPresentationProvider({ children }: { readonly children: ReactNode }): React.JSX.Element {
  const [presenting, setPresenting] = useState(false);
  return <PresentationContext.Provider value={{ presenting, setPresenting }}>{children}</PresentationContext.Provider>;
}

export function useAnimationPresentation() {
  const context = useContext(PresentationContext);
  if (!context) throw new Error("Animation workspaces require AnimationPresentationProvider.");
  return context;
}

function AnimationShell(): React.JSX.Element {
  const { presenting, setPresenting } = useAnimationPresentation();
  const pathname = useLocation({ select: (location) => location.pathname });
  useEffect(() => setPresenting(false), [pathname, setPresenting]);

  return (
    <div className="flex min-h-screen flex-col pb-16 text-zinc-100 lg:pb-0">
      <div hidden={presenting} data-animation-navigation><AppHeader /></div>
      <Outlet />
      {!presenting ? <FeedbackFooter /> : null}
    </div>
  );
}

export function AnimationLayout(): React.JSX.Element {
  return <AnimationPresentationProvider><AnimationShell /></AnimationPresentationProvider>;
}
