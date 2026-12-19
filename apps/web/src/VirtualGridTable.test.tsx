import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { VirtualGridTable } from "./VirtualGridTable.js";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("only renders cells for rows entering the window when scrolling", () => {
  vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Chrome");
  vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(60);
  const offset = vi.spyOn(window, "scrollY", "get").mockReturnValue(0);
  const renderCells = vi.fn((row: string) => [row]);
  render(<VirtualGridTable
    rows={Array.from({ length: 1000 }, (_, i) => `Item ${i}`)}
    estimateSize={60}
    getRowKey={(row) => row}
    gridTemplateColumns="1fr"
    minWidthClassName=""
    headerGroups={[]}
    renderCells={renderCells}
  />);
  const before = screen.getAllByText(/^Item /).length;
  renderCells.mockClear();
  offset.mockReturnValue(180);
  fireEvent.scroll(window);
  const after = screen.getAllByText(/^Item /).length;
  expect(after).toBeGreaterThan(before);
  expect(renderCells).toHaveBeenCalledTimes(after - before);
});
