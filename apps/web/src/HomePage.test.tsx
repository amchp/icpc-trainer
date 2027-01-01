import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const connection = vi.hoisted(() => ({
  status: "ready" as "loading" | "ready" | "error",
  hasConnectedJudge: false,
  leetcode: null as { expired: boolean } | null,
  refresh: vi.fn()
}));

vi.mock("./ConnectedJudgesContext.js", () => ({
  useConnectedJudges: () => connection
}));

vi.mock("./useLeetcode.js", () => ({ useLeetcodeStatus: () => ({ data: connection.leetcode }) }));

vi.mock("./useProblemIntent.js", () => ({ useProblemIntent: () => ({}) }));

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, to, search, hash, ...props }: { children: ReactNode; to: string; hash?: string; search?: Record<string, string> }) => {
    const params = new URLSearchParams(search);
    return <a href={`${to}${params.size > 0 ? `?${params}` : ""}${hash ? `#${hash}` : ""}`} {...props}>{children}</a>;
  }
}));

import { HomePage } from "./HomePage.js";
import { i18n } from "./i18n/i18n.js";

const activityLinks = () => within(screen.getByRole("navigation")).getAllByRole("link");

beforeEach(() => {
  connection.status = "ready";
  connection.hasConnectedJudge = false;
  connection.leetcode = null;
  connection.refresh.mockReset();
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage("en");
});

describe("HomePage", () => {
  it("keeps core tools available while checking connections and after setup", () => {
    connection.status = "loading";
    const { rerender } = render(<HomePage />);
    const destinations = [
      "/find-problems", "/find-problems?participation=participated", "/revisit", "/weak-topics", "/weekly-recap",
      "/contests", "/contests?participation=not-participated", "/contests?participation=participated",
      "/resources", "/animations", "/profiles", "/friends", "/leaderboard", "/judges", "/judges#mcp"
    ];
    expect(activityLinks().map(link => link.getAttribute("href"))).toEqual(destinations);
    expect(screen.queryByText(/leetcode/i)).not.toBeInTheDocument();

    connection.status = "ready";
    rerender(<HomePage />);
    expect(screen.getByRole("link", { name: "Connect a judge" })).toHaveAttribute("href", "/connect-judges");
    connection.leetcode = { expired: false };
    rerender(<HomePage />);
    expect(screen.getByRole("link", { name: "Judges" })).toHaveAttribute("href", "/judges");
    const menu = within(screen.getByRole("navigation"));
    expect(menu.queryByText("Recently solved")).not.toBeInTheDocument();
    const community = within(menu.getByRole("region", { name: "Community" }));
    expect(community.getAllByRole("link").map(link => link.getAttribute("href"))).toEqual(["/profiles", "/friends", "/leaderboard"]);
  });

  it.each([
    ["leetcode", "Judges", "/judges"],
    ["mcp", "MCP connection", "/judges#mcp"],
    ["journal", "Weekly recap", "/weekly-recap"],
    ["recently solved", "Weekly recap", "/weekly-recap"],
    ["upsolving", "Upsolving", "/find-problems?participation=participated"],
    ["find contest", "Find a Contest", "/contests?participation=not-participated"],
    ["contest history", "Contest History", "/contests?participation=participated"],
    ["graph theory", "Graph Theory", "/resources/graph-theory"],
    ["contests", "Contests", "/contests"],
    ["add friends", "Friends", "/friends"]
  ])("finds %s through its destination", (query, name, href) => {
    connection.hasConnectedJudge = true;
    render(<HomePage />);
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: query } });
    expect(activityLinks()[0]).toHaveAccessibleName(name);
    expect(activityLinks()[0]).toHaveAttribute("href", href);
  });

  it("prioritizes Spanish page names and finds the visible setup action", async () => {
    await i18n.changeLanguage("es");
    render(<HomePage />);
    const input = screen.getByRole("searchbox");
    for (const [value, href] of [
      ["Concursos", "/contests"], ["Jueces", "/judges"], ["Conectar un juez", "/connect-judges"],
      ["clasificacion", "/leaderboard"], ["buscar problemas", "/find-problems"]
    ]) {
      fireEvent.change(input, { target: { value } });
      expect(activityLinks()[0]).toHaveAttribute("href", href);
    }
  });

  it("supports keyboard navigation, empty results and returning to core tools", () => {
    render(<HomePage />);
    const input = screen.getByRole("searchbox");
    fireEvent.change(input, { target: { value: "xyzzy" } });
    expect(screen.getByRole("status")).toHaveTextContent("No matches");
    fireEvent.click(screen.getByRole("button", { name: "Clear search" }));
    expect(input).toHaveFocus();
    fireEvent.change(input, { target: { value: "practice" } });
    fireEvent.keyDown(input, { key: "ArrowDown" });
    const links = activityLinks();
    expect(links[0]).toHaveFocus();
    fireEvent.keyDown(links[0]!, { key: "ArrowDown" });
    expect(links[1]).toHaveFocus();
    fireEvent.keyDown(links[1]!, { key: "Escape" });
    expect(input).toHaveFocus();
    expect(input).toHaveValue("");
    expect(screen.getByRole("link", { name: "Friends" })).toBeVisible();
  });

  it("keeps tools available when connection checks fail and allows retries", async () => {
    connection.status = "error";
    connection.refresh.mockRejectedValueOnce(new Error("Unavailable"));
    connection.refresh.mockImplementationOnce(async () => { connection.status = "ready"; });
    render(<HomePage />);
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Problems" })).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Connect a judge" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
