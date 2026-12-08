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
        className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#090d14] px-4 text-center text-slate-100"
      >
        <h1 className="text-2xl font-bold tracking-tight">Something went wrong</h1>
        <p className="max-w-md text-sm text-slate-400">{displayMessage}</p>
        {error.digest && (
          <p className="font-mono text-xs text-slate-500">
            Error ID: {error.digest}
          </p>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={reset}
            className="rounded-md bg-emerald-500 px-4 py-2 text-sm font-medium text-slate-950 hover:bg-emerald-400"
          >
            Try again
          </button>
          {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
          <a
            href="/"
            className="rounded-md border border-slate-700 px-4 py-2 text-sm font-medium text-slate-200 hover:bg-slate-800"
          >
            Back to Lobby
          </a>
        </div>
      </body>
    </html>
  );
}
