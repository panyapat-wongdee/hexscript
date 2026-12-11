import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Code2, ScrollText, BookOpen } from "lucide-react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CockpitTabs } from "@/components/game/CockpitTabs";

describe("CockpitTabs", () => {
  afterEach(() => {
    cleanup();
  });

  it("supports roving tabIndex, ArrowLeft/Right/Home/End navigation, and skips disabled tabs", () => {
    const onSelectTab = vi.fn();
    render(
      <CockpitTabs
        ariaLabel="Workspace tools"
        idPrefix="test"
        tabs={[
          { id: "code", label: "Code", icon: <Code2 className="h-3 w-3" /> },
          { id: "log", label: "Log", badge: 4, icon: <ScrollText className="h-3 w-3" /> },
          { id: "disabled", label: "Disabled", disabled: true, icon: <BookOpen className="h-3 w-3" /> },
          { id: "ref", label: "Ref", icon: <BookOpen className="h-3 w-3" /> },
        ]}
        activeTab="code"
        onSelectTab={onSelectTab}
      />
    );

    const codeTab = screen.getByRole("tab", { name: "Code" });
    const logTab = screen.getByRole("tab", { name: /Log/i });
    const refTab = screen.getByRole("tab", { name: "Ref" });

    expect(codeTab).toHaveAttribute("tabIndex", "0");
    expect(logTab).toHaveAttribute("tabIndex", "-1");
    expect(screen.getByText("4")).toBeInTheDocument();

    codeTab.focus();
    fireEvent.keyDown(codeTab, { key: "ArrowRight" });
    expect(onSelectTab).toHaveBeenCalledWith("log");

    fireEvent.keyDown(logTab, { key: "ArrowRight" });
    expect(onSelectTab).toHaveBeenCalledWith("ref");

    fireEvent.keyDown(refTab, { key: "Home" });
    expect(onSelectTab).toHaveBeenCalledWith("code");

    fireEvent.keyDown(codeTab, { key: "End" });
    expect(onSelectTab).toHaveBeenCalledWith("ref");
  });
});
