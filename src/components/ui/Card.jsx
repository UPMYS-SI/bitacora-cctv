export function Card({ className = '', children, ...props }) {
  return (
    <div className={`ui-card ${className}`.trim()} {...props}>
      {children}
    </div>
  );
}

const STAT_ACCENTS = {
  neutral: {
    card: 'bg-white border-slate-200',
    icon: 'bg-slate-100 text-slate-600',
    value: 'text-slate-900',
  },
  ok: {
    card: 'bg-white border-green-200',
    icon: 'bg-green-50 text-green-700',
    value: 'text-green-800',
  },
  danger: {
    card: 'bg-white border-red-200',
    icon: 'bg-red-50 text-red-700',
    value: 'text-red-700',
  },
  warn: {
    card: 'bg-white border-amber-200',
    icon: 'bg-amber-50 text-amber-800',
    value: 'text-amber-900',
  },
  info: {
    card: 'bg-white border-blue-200',
    icon: 'bg-blue-50 text-blue-700',
    value: 'text-blue-800',
  },
};

export function StatCard({ label, value, hint = '', tone = 'neutral', icon: Icon = null, className = '' }) {
  const styles = STAT_ACCENTS[tone] || STAT_ACCENTS.neutral;
  return (
    <div className={`rounded-[12px] border px-4 py-3.5 ${styles.card} ${className}`.trim()}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-slate-600">{label}</span>
        {Icon && (
          <span aria-hidden="true" className={`inline-flex h-7 w-7 items-center justify-center rounded-[8px] ${styles.icon}`}>
            <Icon className="h-4 w-4" strokeWidth={1.8} />
          </span>
        )}
      </div>
      <div className="mt-1.5 flex items-baseline gap-2">
        <strong className={`text-2xl font-bold tracking-tight tabular-nums leading-none ${styles.value}`}>
          {value}
        </strong>
        {hint && <span className="text-xs text-slate-500">{hint}</span>}
      </div>
    </div>
  );
}
