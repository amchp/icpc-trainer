import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const navigateMock = vi.hoisted(() => vi.fn());

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => navigateMock
}));

import { useCommandPaletteShortcut } from "./useCommandPaletteShortcut.js";
import { CommandPalette, filterPaletteEntries, type PaletteEntry } from "./CommandPalette.js";

const entries: PaletteEntry[] = [
  { id: "a", label: "Leaderboard", group: "Community", to: "/leaderboard", keywords: "Rankings by problems solved" },
  { id: "b", label: "Graph Theory", group: "Guides", to: "/resources/graph-theory", keywords: "graph theory" },
  { id: "c", label: "Profiles", group: "Community", to: "/profiles", keywords: "Manage your profiles roster" }
];

function Harness(): React.JSX.Element {
  const [open, setOpen] = useState(false);
  useCommandPaletteShortcut(() => setOpen(true));
  return <CommandPalette open={open} onOpenChange={setOpen} />;
}

beforeAll(() => {
  // jsdom does not implement modal dialogs; mirror their open-attribute behaviour.
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute("open", "");
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute("open");
  };
});

afterEach(() => {
  cleanup();
  navigateMock.mockReset();
});

describe("filterPaletteEntries", () => {
  it("returns every entry in order for an empty query", () => {
    expect(filterPaletteEntries(entries, "  ")).toEqual(entries);
  });

  it("requires every token to match across label, group, and keywords", () => {
    expect(filterPaletteEntries(entries, "community rank").map(({ id }) => id)).toEqual(["a"]);
    expect(filterPaletteEntries(entries, "COMMUNITY").map(({ id }) => id)).toEqual(["a", "c"]);
  });

  it("returns nothing when no entry matches", () => {
    expect(filterPaletteEntries(entries, "zzz")).toEqual([]);
  });
});

describe("CommandPalette", () => {
  it("opens with Ctrl+K, filters, and navigates to the active result on Enter", () => {
    render(<Harness />);
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = screen.getByRole("combobox", { name: "Search pages and guides" });
    fireEvent.change(input, { target: { value: "lead" } });

    expect(screen.getAllByRole("option")).toHaveLength(1);
    expect(screen.getByRole("option", { name: "Leaderboard" })).toHaveAccessibleDescription("Rankings by problems solved");
    fireEvent.keyDown(input, { key: "Enter" });

    expect(navigateMock).toHaveBeenCalledWith({ to: "/leaderboard" });
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("links MCP searches directly to setup in Judges", () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "MCP" } });
    expect(screen.getByRole("option")).toHaveAccessibleName("MCP connection");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(navigateMock).toHaveBeenCalledWith({ to: "/judges", hash: "mcp" });
  });

  it("moves the active option with arrow keys and shows an empty state", () => {
    render(<Harness />);
    fireEvent.keyDown(window, { key: "K", metaKey: true });
    const input = screen.getByRole("combobox");

    fireEvent.change(input, { target: { value: "graph" } });
    expect(screen.getByRole("option", { name: "Graph Theory" })).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(navigateMock).toHaveBeenCalledWith({ to: "/resources/graph-theory" });

    fireEvent.keyDown(window, { key: "k", ctrlKey: true });
    const reopened = screen.getByRole("combobox");
    expect(reopened).toHaveValue("");
    fireEvent.keyDown(reopened, { key: "ArrowDown" });
    expect(screen.getAllByRole("option")[1]).toHaveAttribute("aria-selected", "true");
    fireEvent.keyDown(reopened, { key: "ArrowUp" });
    fireEvent.keyDown(reopened, { key: "ArrowUp" });
    expect(screen.getAllByRole("option").at(-1)).toHaveAttribute("aria-selected", "true");

    fireEvent.change(reopened, { target: { value: "zzz" } });
    expect(screen.getByText("No matches")).toBeInTheDocument();
  });
});
