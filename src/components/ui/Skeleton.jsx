export function Skeleton({ className = '' }) {
  return <div aria-hidden="true" className={`animate-pulse rounded-[8px] bg-slate-200/80 ${className}`.trim()} />;
}

export function DashboardSkeleton() {
  return (
    <section role="status" aria-label="Cargando bitácora" className="space-y-5">
      <span className="sr-only">Cargando inventario e historial…</span>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="space-y-2">
          <Skeleton className="h-7 w-52" />
          <Skeleton className="h-4 w-72" />
        </div>
        <Skeleton className="h-7 w-40 rounded-full" />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="ui-card p-4 space-y-2.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-7 w-16" />
        </div>
        <div className="ui-card p-4 space-y-2.5">
          <Skeleton className="h-3.5 w-28" />
          <Skeleton className="h-7 w-16" />
        </div>
        <div className="ui-card p-4 space-y-2.5">
          <Skeleton className="h-3.5 w-20" />
          <Skeleton className="h-7 w-16" />
        </div>
      </div>
      <div className="ui-card p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-9 w-64" />
        </div>
        <div className="space-y-2 pt-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      </div>
    </section>
  );
}
