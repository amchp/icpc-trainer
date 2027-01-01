import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";

const auth = vi.hoisted(() => ({ isSignedIn: true, userId: "user_1" }));
const navigateMock = vi.hoisted(() => vi.fn());
const selectLocaleMock = vi.hoisted(() => vi.fn());
const routerState = vi.hoisted(() => ({ pathname: "/find-problems" }));

vi.mock("@clerk/clerk-react", () => {
  const UserButton = Object.assign(
    ({ children }: { readonly children?: ReactNode }) => (
      <div data-testid="user-menu">
        <button type="button" aria-label="User menu" />
        {children}
      </div>
    ),
    {
      MenuItems: ({ children }: { readonly children: ReactNode }) => <>{children}</>,
      Action: ({ label, onClick }: { readonly label: string; readonly onClick: () => void }) => (
        <button type="button" onClick={onClick}>{label}</button>
      )
    }
  );
  return {
    useAuth: () => auth,
    SignInButton: ({ children }: { readonly children: ReactNode }) => children,
    UserButton
  };
});

vi.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { hasSyncedContests: false, syncedContestJudges: [] }, isLoading: false })
}));

vi.mock("./useLeetcode.js", () => ({ useLeetcodeSync: () => ({ connected: false, isPending: false }) }));
vi.mock("./useProblemIntent.js", () => ({ useProblemIntent: () => ({}) }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ activeProps: _activeProps, children, to, search, activeOptions: _activeOptions, ...props }: {
    activeProps?: unknown; activeOptions?: unknown; children: ReactNode; to: string; search?: Record<string, string>
  }) => (
    <a href={search ? `${to}?${new URLSearchParams(search)}` : to} {...props}>{children}</a>
  ),
  useNavigate: () => navigateMock,
  useRouterState: ({ select }: { readonly select: (state: { readonly location: { readonly pathname: string } }) => unknown }) =>
    select({ location: { pathname: routerState.pathname } })
}));

vi.mock("./ConnectedJudgesContext.js", () => ({
  useConnectedJudges: () => ({ connectedJudges: [{ id: "codeforces", label: "Codeforces" }], hasConnectedJudge: true })
}));

vi.mock("./i18n/LocaleProvider.js", () => ({
  useLocale: () => ({ locale: "en", selectLocale: selectLocaleMock })
}));

vi.mock("./i18n/LanguageButton.js", () => ({
  LanguageButton: ({ fullWidth = false }: { className?: string; fullWidth?: boolean }) => (
    <select aria-label="Choose language" data-full-width={fullWidth} defaultValue="en">
      <option value="en" aria-label="English">🇺🇸</option>
      <option value="es" aria-label="Español">🇪🇸</option>
    </select>
  )
}));

vi.mock("./SyncContext.js", () => ({
  useSync: () => ({ startSync: vi.fn(), status: "idle" })
}));

vi.mock("./Toaster.js", () => ({
  useToaster: () => ({ warning: vi.fn() })
}));

import { AppHeader } from "./AppHeader.js";

afterEach(() => {
  cleanup();
  auth.isSignedIn = true;
  routerState.pathname = "/find-problems";
  navigateMock.mockReset();
  selectLocaleMock.mockReset();
});

const primaryNavigation = () => screen.getByRole("navigation", { name: "Primary" });

describe("AppHeader", () => {
  it("links directly to the home menu with only a question mark at the far right", () => {
    render(<AppHeader />);

    const help = screen.getByRole("link", { name: "Site help" });
    expect(help).toHaveAttribute("href", "/");
    expect(help.textContent).toBe("?");
    expect(help).not.toHaveAttribute("aria-haspopup");
    expect(help.parentElement?.lastElementChild).toBe(help);
    expect(help).not.toHaveClass("hidden");
  });

  it("provides public navigation and sign-in without account controls for guests", () => {
    auth.isSignedIn = false;
    render(<AppHeader />);
    expect(screen.getByRole("link", { name: "Guides" })).toHaveAttribute("href", "/resources");
    expect(screen.getByRole("link", { name: "Visualizations" })).toHaveAttribute("href", "/animations");
    expect(screen.getByRole("button", { name: "Sign in" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sync/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Main" })).not.toBeInTheDocument();
  });

  it("shows three intent groups in the desktop row with search and sync", () => {
    render(<AppHeader />);

    const nav = primaryNavigation();
    expect(nav).toHaveClass("hidden", "lg:flex");
    expect(nav.parentElement).toHaveClass("h-14", "items-center");
    expect(within(nav).getAllByRole("button").map((button) => button.textContent)).toEqual(["Practice", "Learn", "Community"]);
    expect(within(nav).getByRole("button", { name: "Practice" })).toHaveAttribute("data-active", "true");
    expect(screen.getByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sync" })).toBeInTheDocument();
  });

  it("opens one group menu at a time and closes it with Escape", () => {
    render(<AppHeader />);
    const nav = primaryNavigation();

    fireEvent.click(within(nav).getByRole("button", { name: "Practice" }));
    const practice = screen.getByRole("menu", { name: "Practice" });
    expect(within(practice).getAllByRole("menuitem").map((item) => item.getAttribute("href"))).toEqual([
      "/find-problems",
      "/find-problems?participation=participated",
      "/contests",
      "/revisit",
      "/weak-topics",
      "/weekly-recap"
    ]);
    expect(within(practice).queryByText(/waiting/)).not.toBeInTheDocument();
    expect(within(practice).getByRole("menuitem", { current: "page" })).toHaveAttribute("href", "/find-problems");

    fireEvent.click(within(nav).getByRole("button", { name: "Learn" }));
    expect(screen.queryByRole("menu", { name: "Practice" })).not.toBeInTheDocument();
    expect(screen.getByRole("menu", { name: "Learn" })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
  });

  it("opens group menus on mouse hover and pins them on click", () => {
    vi.useFakeTimers();
    try {
      render(<AppHeader />);
      const trigger = within(primaryNavigation()).getByRole("button", { name: "Practice" });
      const wrapper = trigger.parentElement as HTMLElement;

      fireEvent.pointerEnter(wrapper, { pointerType: "mouse" });
      expect(screen.getByRole("menu", { name: "Practice" })).toBeInTheDocument();

      fireEvent.pointerLeave(wrapper, { pointerType: "mouse" });
      act(() => vi.advanceTimersByTime(200));
      expect(screen.queryByRole("menu")).not.toBeInTheDocument();

      fireEvent.pointerEnter(wrapper, { pointerType: "mouse" });
      fireEvent.click(trigger);
      fireEvent.pointerLeave(wrapper, { pointerType: "mouse" });
      act(() => vi.advanceTimersByTime(200));
      expect(screen.getByRole("menu", { name: "Practice" })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("ignores touch hover so taps still toggle menus", () => {
    render(<AppHeader />);
    const trigger = within(primaryNavigation()).getByRole("button", { name: "Practice" });

    fireEvent.pointerEnter(trigger.parentElement as HTMLElement, { pointerType: "touch" });
    expect(screen.queryByRole("menu")).not.toBeInTheDocument();
    fireEvent.click(trigger);
    expect(screen.getByRole("menu", { name: "Practice" })).toBeInTheDocument();
  });

  it("highlights the Learn group on nested guide pages", () => {
    routerState.pathname = "/resources/greedy";
    render(<AppHeader />);
    expect(within(primaryNavigation()).getByRole("button", { name: "Learn" })).toHaveAttribute("data-active", "true");
    expect(within(primaryNavigation()).getByRole("button", { name: "Practice" })).not.toHaveAttribute("data-active");
  });

  it("moves Judges and the language switch into the user menu", () => {
    render(<AppHeader />);
    const userMenu = screen.getByTestId("user-menu");

    fireEvent.click(within(userMenu).getByRole("button", { name: "Judges" }));
    expect(navigateMock).toHaveBeenCalledWith({ to: "/judges" });

    fireEvent.click(within(userMenu).getByRole("button", { name: "Cambiar a español" }));
    expect(selectLocaleMock).toHaveBeenCalledWith("es");
    expect(screen.queryByRole("combobox", { name: "Choose language" })).not.toBeInTheDocument();
  });

  it("uses a bottom tab bar with group sheets on small screens", () => {
    render(<AppHeader />);
    const tabBar = screen.getByRole("navigation", { name: "Main" });
    expect(within(tabBar).getAllByRole("button").map((button) => button.textContent)).toEqual(["Practice", "Learn", "Community", "Me"]);

    fireEvent.click(within(tabBar).getByRole("button", { name: "Community" }));
    const sheet = screen.getByRole("dialog", { name: "Community" });
    expect(within(sheet).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/profiles", "/friends", "/leaderboard"]);

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog", { name: "Community" })).not.toBeInTheDocument();

    fireEvent.click(within(tabBar).getByRole("button", { name: "Me" }));
    const meSheet = screen.getByRole("dialog", { name: "Me" });
    expect(within(meSheet).getByRole("link", { name: "Judges" })).toHaveAttribute("href", "/judges");
    expect(within(meSheet).getByRole("combobox", { name: "Choose language" })).toHaveAttribute("data-full-width", "true");
  });
});
