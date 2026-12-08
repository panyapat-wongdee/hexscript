"use client";

import { useEffect } from "react";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[HexScript GlobalError]", error);
  }, [error]);

  const isProd = process.env.NODE_ENV === "production";
  const displayMessage =
    !isProd && error.message
      ? error.message
      : "An unexpected application error occurred while loading HexScript.";

  return (
    <html lang="en" className="dark">
      <body
        style={{ backgroundColor: "#090d14", color: "#f1f5f9" }}
        className="hex-tactical-bg min-h-dvh bg-[#090d14] text-slate-100"
      >
        <main
          id="main-content"
          className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center"
        >
          <div className="flex w-full max-w-md flex-col items-center gap-4 rounded-xl border border-slate-700/80 bg-[#111827]/95 p-6 shadow-xl">
            <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
            <p className="text-sm text-slate-400">{displayMessage}</p>
            {error.digest && (
              <p className="font-mono text-xs tabular-nums text-slate-400">
                Error ID: {error.digest}
              </p>
            )}
            <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
              <button
                type="button"
                onClick={reset}
                className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-medium text-slate-950 transition-colors hover:bg-emerald-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090d14]"
              >
                Try again
              </button>
              {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
              <a
                href="/"
                className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 transition-colors hover:bg-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-400 focus-visible:ring-offset-2 focus-visible:ring-offset-[#090d14]"
              >
                Back to Lobby
              </a>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
