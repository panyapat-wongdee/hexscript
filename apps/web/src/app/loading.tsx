export default function Loading() {
  return (
    <main
      id="main-content"
      role="status"
      aria-live="polite"
      className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-[var(--surface-canvas)] px-4 py-10"
    >
      <div className="flex flex-col items-center gap-3 text-center">
        <div
          aria-hidden="true"
          className="h-9 w-9 animate-spin rounded-full border-2 border-primary/30 border-t-primary motion-reduce:animate-none"
        />
        <p className="text-sm text-muted-foreground">Loading HexScript Arena…</p>
      </div>
      <div
        aria-hidden="true"
        className="grid w-full max-w-4xl grid-cols-1 gap-4 md:grid-cols-3"
      >
        <div className="h-32 animate-pulse rounded-lg border border-border bg-[var(--surface-panel)] motion-reduce:animate-none md:col-span-2" />
        <div className="h-32 animate-pulse rounded-lg border border-border bg-[var(--surface-panel)] motion-reduce:animate-none" />
      </div>
    </main>
  );
}
