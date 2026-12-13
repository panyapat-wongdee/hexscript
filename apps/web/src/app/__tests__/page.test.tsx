import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import HomePage from "@/app/page";
import { savePlayerName } from "@/lib/storage";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: vi.fn(),
  }),
}));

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
  let memoryStorage: Storage;

  beforeEach(() => {
    const store = new Map<string, string>();
    memoryStorage = {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(key: string) {
        return store.has(key) ? (store.get(key) ?? null) : null;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(key: string) {
        store.delete(key);
      },
      setItem(key: string, value: string) {
        store.set(key, String(value));
      },
    };
    Object.defineProperty(window, "localStorage", {
      value: memoryStorage,
      configurable: true,
      writable: true,
    });
  });

  it("renders Direct Command Deck on first visit with logo, nav links, and lobby tabs without Name Gate", () => {
    render(<HomePage />);

    expect(
      screen.getByRole("heading", { name: /^hexscript$/i })
    ).toBeInTheDocument();
    expect(screen.getByAltText(/hexscript logo/i)).toHaveAttribute(
      "src",
      "/icon.svg"
    );
    expect(
      screen.getByRole("link", { name: /how to play/i })
    ).toHaveAttribute("href", "/how-to-play");
    expect(
      screen.getByRole("link", { name: /puzzles/i })
    ).toHaveAttribute("href", "/puzzles");
    expect(
      screen.getByRole("heading", { name: /active rooms/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /create match/i })
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/room id/i)).toBeInTheDocument();
    expect(
      screen.queryByLabelText(/key capabilities/i)
    ).not.toBeInTheDocument();
  });

  it("displays saved player callsign in the lobby header when already saved", () => {
    savePlayerName("Commander One");
    render(<HomePage />);

    expect(screen.getByTestId("active-player-name")).toHaveTextContent(
      "Commander One"
    );
    expect(
      screen.getByRole("heading", { name: /active rooms/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /create match/i })
    ).toBeInTheDocument();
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
