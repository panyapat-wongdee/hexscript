import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ViewportNotice } from "@/components/ui/viewport-notice";

describe("ViewportNotice", () => {
  it("renders a tablet/laptop viewport requirement notice hidden on md+", () => {
    render(<ViewportNotice title="Arena" />);
    const notice = screen.getByTestId("viewport-notice");
    expect(notice.className).toContain("md:hidden");
    expect(screen.getByText(/768px/i)).toBeTruthy();
    expect(screen.getByRole("link", { name: /lobby/i })).toBeTruthy();
  });
});
