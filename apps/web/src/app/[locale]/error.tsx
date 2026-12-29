'use client';

type RouteErrorProps = {
  error: Error & { digest?: string };
  retry: () => void;
};

export default function Error({ error, retry }: RouteErrorProps) {
  return (
    <main
      role="alert"
      className="container-shell flex min-h-[50dvh] items-center justify-center py-12"
    >
      <section className="w-full max-w-lg rounded-xl border border-border bg-card p-6 text-center shadow-sm sm:p-8">
        <div
          aria-hidden="true"
          className="mx-auto mb-4 flex size-12 items-center justify-center rounded-full bg-destructive/10 text-xl text-destructive"
        >
          !
        </div>
        <h1 className="text-lg font-semibold">تعذّر تحميل هذه الصفحة</h1>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">
          حدث خطأ غير متوقع. يمكنك إعادة المحاولة دون فقدان بقية التطبيق.
        </p>
        <p className="mt-1 text-xs text-muted-foreground" lang="en">
          Something went wrong. Please try again.
        </p>
        {error.digest ? (
          <p className="mt-3 font-mono text-xs text-muted-foreground" dir="ltr">
            Reference: {error.digest}
          </p>
        ) : null}
        <button
          type="button"
          onClick={() => retry()}
          className="mt-6 inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          إعادة المحاولة
        </button>
      </section>
    </main>
  );
}
