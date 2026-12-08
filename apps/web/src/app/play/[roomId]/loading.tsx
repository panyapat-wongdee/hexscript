export default function PlayRoomLoading() {
  return (
    <main
      id="main-content"
      role="status"
      aria-live="polite"
      className="hex-tactical-bg flex min-h-dvh flex-col gap-4 px-4 py-5 lg:px-6"
    >
      <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col gap-4">
        <div
          aria-hidden="true"
          className="h-16 w-full animate-pulse rounded-xl border border-border/70 bg-card/60 motion-reduce:animate-none"
        />
        <div className="grid flex-1 grid-cols-1 gap-4 lg:grid-cols-12">
          <div
            aria-hidden="true"
            className="min-h-[360px] animate-pulse rounded-xl border border-border/70 bg-card/50 motion-reduce:animate-none lg:col-span-7"
          />
          <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-border/70 bg-card/60 p-8 text-center lg:col-span-5">
            <div
              aria-hidden="true"
              className="h-9 w-9 animate-spin rounded-full border-2 border-primary/30 border-t-primary motion-reduce:animate-none"
            />
            <p className="text-sm text-muted-foreground">
              Connecting to match room…
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
