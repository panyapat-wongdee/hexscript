import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

vi.mock("next/image", () => ({
  default: function MockImage(props: {
    src: string;
    alt: string;
    width?: number;
    height?: number;
    className?: string;
    priority?: boolean;
  }) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={props.src}
        alt={props.alt}
        width={props.width}
        height={props.height}
        className={props.className}
      />
    );
  },
}));

describe("HomePage", () => {
  it("renders the HexScript foundation heading, runtime endpoints, and navigation", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("heading", { name: /hexscript/i })
    ).toBeInTheDocument();
    expect(screen.getByAltText(/hexscript logo/i)).toBeInTheDocument();
    expect(screen.getByText("http://localhost:8080")).toBeInTheDocument();
    expect(screen.getByText("ws://localhost:8080/ws")).toBeInTheDocument();
    expect(screen.getByText(/foundation ready/i)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /how to play/i })
    ).toHaveAttribute("href", "/howToPlay/main.png");
  });
});

describe("UI primitives", () => {
  it("renders Button, Card, and Badge primitives cleanly", () => {
    render(
      <Card>
        <CardHeader>
          <CardTitle>Territory Status</CardTitle>
          <CardDescription>Live game runtime</CardDescription>
        </CardHeader>
        <CardContent>
          <Badge variant="outline">Connected</Badge>
          <Button variant="secondary" size="sm">
            Launch
          </Button>
        </CardContent>
      </Card>
    );

    expect(
      screen.getByRole("heading", { name: "Territory Status" })
    ).toBeInTheDocument();
    expect(screen.getByText("Live game runtime")).toBeInTheDocument();
    expect(screen.getByText("Connected")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Launch" })
    ).toHaveAttribute("type", "button");
  });
});
