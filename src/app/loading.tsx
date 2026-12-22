
export default function Loading() {
  return (
    <main
      className="min-h-screen bg-(--bg) px-4 py-8 sm:px-6 lg:px-8"
      role="status"
      aria-busy="true"
      aria-label="Loading operational workspace"
    >
      <div
        className="k0-page space-y-7"
      >
        <span className="sr-only">
          Loading operational workspace...
        </span>

        {/* Page heading */}
        <div className="space-y-3">
          <div className="h-8 w-64 max-w-full animate-pulse rounded-md bg-(--surface-muted)" />
          <div className="h-4 w-96 max-w-full animate-pulse rounded-md bg-(--surface-muted)" />
        </div>

        {/* Main workspace */}
        <div className="overflow-hidden rounded-xl border border-(--line) bg-(--surface)">
          <div className="flex items-center justify-between border-b border-(--line) p-5">
            <div className="h-5 w-40 animate-pulse rounded bg-(--surface-muted)" />
            <div className="h-9 w-28 animate-pulse rounded-md bg-(--surface-muted)" />
          </div>

          <div className="space-y-4 p-5">
            {Array.from({ length: 5 }).map((_, index) => (
              <div
                key={index}
                className="flex items-center gap-4 border-b border-(--line) pb-4 last:border-0"
              >
                <div className="h-10 w-10 shrink-0 animate-pulse rounded-lg bg-(--surface-muted)" />

                <div className="min-w-0 flex-1 space-y-2">
                  <div className="h-4 w-48 max-w-full animate-pulse rounded bg-(--surface-muted)" />
                  <div className="h-3 w-72 max-w-full animate-pulse rounded bg-(--surface-muted)" />
                </div>

                <div className="hidden h-7 w-20 animate-pulse rounded-md bg-(--surface-muted) sm:block" />
              </div>
            ))}
          </div>
        </div>
      </div>
    </main>
  );
}
