import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { afterEach, expect, it } from "vitest";
import { PrivateTagOptions, PrivateTagPicker } from "./PrivateTagPicker.js";

afterEach(cleanup);

function Picker({ initial = [] }: { initial?: string[] }) {
  const [selected, setSelected] = useState(initial);
  return (
    <PrivateTagOptions value={["trees", "segment trees", "graphs", "trees"]}>
      <PrivateTagPicker selected={selected} onChange={setSelected} />
    </PrivateTagOptions>
  );
}

it("matches exact names first and keeps selection across keyboard and pointer searches", () => {
  render(<Picker />);
  const input = screen.getByRole("combobox", { name: "My tags" });
  const toggle = screen.getByRole("button", { name: "Toggle tag suggestions" });
  fireEvent.click(toggle);
  expect(input).toHaveFocus();
  expect(screen.getAllByRole("option")).toHaveLength(3);
  fireEvent.change(input, { target: { value: "TREES" } });
  expect(screen.getAllByRole("option")).toHaveLength(2);
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("button", { name: "Remove trees" })).toBeVisible();
  fireEvent.change(input, { target: { value: "trees" } });
  fireEvent.keyDown(input, { key: "ArrowDown" });
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.getByRole("button", { name: "Remove segment trees" })).toBeVisible();
  fireEvent.click(screen.getByRole("option", { name: "trees" }));
  expect(screen.queryByRole("button", { name: "Remove trees" })).not.toBeInTheDocument();
  fireEvent.click(toggle);
  expect(input).toHaveAttribute("aria-expanded", "false");
  expect(screen.getByRole("button", { name: "Remove segment trees" })).toBeVisible();
});

it("keeps past private tags editable at the selection limit", () => {
  render(<Picker initial={Array.from({ length: 20 }, (_, index) => "practice " + index)} />);
  const input = screen.getByRole("combobox");
  fireEvent.click(input);
  expect(screen.getByRole("option", { name: "graphs" })).toHaveAttribute("aria-disabled", "true");
  fireEvent.keyDown(input, { key: "Enter" });
  expect(screen.queryByRole("button", { name: "Remove graphs" })).not.toBeInTheDocument();
  expect(screen.queryByRole("option", { name: "practice 1" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Remove practice 1" }));
  fireEvent.click(screen.getByRole("option", { name: "graphs" }));
  expect(screen.getByRole("button", { name: "Remove graphs" })).toBeVisible();
  fireEvent.blur(input);
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
});
