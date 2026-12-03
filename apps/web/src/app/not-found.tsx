import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

export default function NotFound() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
      <h1 className="text-3xl font-bold tracking-tight">404 — Sector Not Found</h1>
      <p className="max-w-md text-sm text-muted-foreground">
        The requested HexScript page or match route does not exist.
      </p>
      <Link href="/" className={buttonVariants({ variant: "default" })}>
        Return to Lobby
      </Link>
    </main>
  );
}
