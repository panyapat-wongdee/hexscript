import Image from "next/image";
import Link from "next/link";
import { Terminal, Radio, Layers } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { getRuntimeEnv } from "@/lib/env";
import { cn } from "@/lib/utils";

export default function HomePage() {
  const { apiUrl, wsUrl } = getRuntimeEnv();

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-5xl flex-col justify-center gap-8 px-6 py-12">
      <header className="flex flex-col items-start gap-6 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <Image
            src="/logo.png"
            alt="HexScript logo"
            width={64}
            height={64}
            priority
            className="rounded-xl border border-border bg-card p-1"
          />
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-3xl font-bold tracking-tight">HexScript</h1>
              <Badge>Foundation Ready</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Programmable hexagonal territory strategy powered by Spring Boot 4
              and Next.js 16.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <Link
            href="/howToPlay/main.png"
            className={cn(buttonVariants({ variant: "outline" }))}
          >
            How to Play
          </Link>
        </div>
      </header>

      <section className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Terminal className="h-4 w-4 text-primary" />
              REST Endpoint
            </CardTitle>
            <CardDescription>
              Configured via NEXT_PUBLIC_API_URL
            </CardDescription>
          </CardHeader>
          <CardContent>
            <code className="block rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground">
              {apiUrl}
            </code>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Radio className="h-4 w-4 text-primary" />
              STOMP WebSocket
            </CardTitle>
            <CardDescription>
              Configured via NEXT_PUBLIC_WS_URL
            </CardDescription>
          </CardHeader>
          <CardContent>
            <code className="block rounded-md bg-muted px-3 py-2 font-mono text-xs text-foreground">
              {wsUrl}
            </code>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers className="h-4 w-4 text-primary" />
              Frontend Stack
            </CardTitle>
            <CardDescription>
              App Router, Tailwind v4 &amp; Local Monaco
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Badge variant="secondary">Next.js 16</Badge>
            <Badge variant="secondary">React 19</Badge>
            <Badge variant="secondary">Zustand 5</Badge>
            <Badge variant="secondary">Motion</Badge>
          </CardContent>
        </Card>
      </section>
    </main>
  );
}
