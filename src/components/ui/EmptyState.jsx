export default function EmptyState({ icon: Icon = null, title, description = '', action = null, role = undefined, className = '' }) {
  return (
    <div
      role={role}
      className={`ui-card flex flex-col items-center justify-center gap-2.5 px-6 py-10 text-center ${className}`.trim()}
    >
      {Icon && (
        <span aria-hidden="true" className="inline-flex h-11 w-11 items-center justify-center rounded-[10px] border border-slate-200 bg-slate-50 text-slate-500">
          <Icon className="h-5 w-5" strokeWidth={1.75} />
        </span>
      )}
      <div className="space-y-1 max-w-md">
        <h2 className="text-base font-semibold text-slate-900 m-0">{title}</h2>
        {description && <p className="text-sm text-slate-600 m-0">{description}</p>}
      </div>
      {action && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{action}</div>}
    </div>
  );
}
