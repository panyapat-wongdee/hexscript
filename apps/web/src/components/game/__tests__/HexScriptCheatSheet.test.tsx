import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HexScriptCheatSheet } from "@/components/game/HexScriptCheatSheet";

describe("HexScriptCheatSheet", () => {
  it("inserts snippets when clicked and disables buttons in readOnly mode", () => {
    const onInsertSnippet = vi.fn();
    const { rerender } = render(
      <HexScriptCheatSheet onInsertSnippet={onInsertSnippet} />
    );

    const whileBtn = screen.getByRole("button", { name: /while loop/i });
    expect(whileBtn).not.toBeDisabled();
    fireEvent.click(whileBtn);
    expect(onInsertSnippet).toHaveBeenCalledWith(expect.stringContaining("while (4 - steps)"));

    rerender(
      <HexScriptCheatSheet readOnly onInsertSnippet={onInsertSnippet} />
    );
    expect(screen.getByRole("button", { name: /while loop/i })).toBeDisabled();
  });
});
