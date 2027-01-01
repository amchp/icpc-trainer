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
  Link: ({ children, to, search, ...props }: { children: ReactNode; to: string; search?: Record<string, string> }) => {
    const params = new URLSearchParams(search);
    return <a href={`${to}${params.size > 0 ? `?${params}` : ""}`} {...props}>{children}</a>;
  }
}));

import { HomePage } from "./HomePage.js";

const activityLinks = () => within(screen.getByRole("navigation", { name: "Choose your next activity" })).getAllByRole("link");

beforeEach(() => {
  connection.status = "ready";
  connection.hasConnectedJudge = false;
  connection.leetcode = null;
  connection.refresh.mockReset();
});

afterEach(cleanup);

describe("HomePage", () => {
  it("offers only Connect a judge and Learn when no judge is connected", () => {
    render(<HomePage />);

    expect(activityLinks()).toEqual([
      screen.getByRole("link", { name: "Connect a judge" }),
      screen.getByRole("link", { name: "Learn" })
    ]);
    expect(activityLinks().map((link) => link.getAttribute("href"))).toEqual(["/connect-judges", "/resources"]);
    expect(screen.queryByRole("link", { name: "Add profiles" })).not.toBeInTheDocument();
  });

  it("offers practice without contest features for a LeetCode-only connection", () => {
    connection.leetcode = { expired: false };
    render(<HomePage />);
    expect(activityLinks().map(link => link.getAttribute("href"))).toEqual(["/find-problems", "/find-problems?status=solved&sort=solvedAt&direction=desc", "/resources", "/connect-judges"]);
  });

  it("offers all eight destinations with a connected judge without loading profiles or submissions", () => {
    connection.hasConnectedJudge = true;
    render(<HomePage />);

    const labels = ["Find problems", "Upsolving", "Recently solved", "Find contest", "Learn", "Add profiles", "Add friends", "Connect a judge"];
    const destinations = ["/find-problems", "/find-problems?participation=participated", "/find-problems?status=solved&sort=solvedAt&direction=desc", "/contests?participation=not-participated", "/resources", "/profiles", "/friends", "/connect-judges"];
    expect(activityLinks()).toHaveLength(8);
    for (const [index, name] of labels.entries()) {
      expect(activityLinks()[index]).toBe(screen.getByRole("link", { name }));
      expect(activityLinks()[index]).toHaveAttribute("href", destinations[index]);
    }
  });

  it("updates the menu when the shared judge connection changes", () => {
    const { rerender } = render(<HomePage />);
    expect(activityLinks()).toHaveLength(2);

    connection.hasConnectedJudge = true;
    rerender(<HomePage />);
    expect(activityLinks()).toHaveLength(8);

    connection.hasConnectedJudge = false;
    rerender(<HomePage />);
    expect(activityLinks()).toHaveLength(2);
    expect(screen.queryByRole("link", { name: "Find problems" })).not.toBeInTheDocument();
  });

  it("waits for connection status before deciding which menu to display", () => {
    connection.status = "loading";
    const { rerender } = render(<HomePage />);

    expect(screen.getByRole("status", { name: "Loading your options…" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Connect a judge" })).not.toBeInTheDocument();
    connection.status = "ready";
    connection.hasConnectedJudge = true;
    rerender(<HomePage />);
    expect(screen.getByRole("link", { name: "Find problems" })).toBeInTheDocument();
  });

  it("keeps learning and connection setup accessible on errors and handles retry failures", async () => {
    connection.status = "error";
    connection.refresh.mockRejectedValueOnce(new Error("Unavailable"));
    connection.refresh.mockImplementationOnce(async () => {
      connection.status = "ready";
      connection.hasConnectedJudge = true;
    });
    render(<HomePage />);

    expect(screen.getByRole("alert")).toHaveTextContent("We couldn’t check your judge connections");
    expect(screen.getByRole("link", { name: "Learn" })).toHaveAttribute("href", "/resources");
    expect(screen.getByRole("link", { name: "Connect a judge" })).toHaveAttribute("href", "/connect-judges");
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled());
    expect(screen.getByRole("alert")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "Find problems" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the last known connected menu if the connection event stream fails", () => {
    connection.status = "error";
    connection.hasConnectedJudge = true;
    render(<HomePage />);

    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(activityLinks()).toHaveLength(8);
  });
});
