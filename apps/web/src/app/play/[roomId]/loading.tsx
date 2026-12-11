export default function PlayRoomLoading() {
  return (
    <main
      id="main-content"
      role="status"
      aria-live="polite"
      className="flex h-dvh flex-col overflow-hidden bg-[var(--surface-canvas)]"
    >
      <div
        aria-hidden="true"
        className="h-10 shrink-0 border-b border-border bg-[var(--surface-panel)]"
      />
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div
          aria-hidden="true"
          className="w-[58%] shrink-0 border-r border-border bg-[var(--surface-canvas)]"
        />
        <div className="flex min-w-0 flex-1 flex-col items-center justify-center gap-3 bg-[var(--surface-panel)] p-6 text-center">
          <div
            aria-hidden="true"
            className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary motion-reduce:animate-none"
          />
          <p className="text-xs text-muted-foreground">
            Connecting to match room…
          </p>
        </div>
      </div>
    </main>
  );
}
