export default function Loading() {
  return (
    <main
      aria-busy="true"
      aria-live="polite"
      className="container-shell space-y-6 py-6 md:py-10"
    >
      <span className="sr-only">جارٍ تحميل الصفحة… Loading page…</span>
      <div className="space-y-3">
        <div className="h-3 w-28 animate-pulse rounded bg-muted" />
        <div className="h-8 w-2/3 max-w-sm animate-pulse rounded bg-muted" />
        <div className="h-4 w-full max-w-xl animate-pulse rounded bg-muted" />
      </div>
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <div
            key={index}
            className="space-y-4 rounded-xl border border-border bg-card p-5"
          >
            <div className="h-4 w-1/2 animate-pulse rounded bg-muted" />
            <div className="h-8 w-2/3 animate-pulse rounded bg-muted" />
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
            <div className="h-3 w-4/5 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
      <div className="h-56 animate-pulse rounded-xl border border-border bg-muted/40" />
    </main>
  );
}
