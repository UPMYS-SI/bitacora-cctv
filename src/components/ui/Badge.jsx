const TONES = {
  neutral: 'bg-slate-100 text-slate-700 border-slate-200',
  ok: 'bg-green-50 text-green-700 border-green-200',
  danger: 'bg-red-50 text-red-700 border-red-200',
  warn: 'bg-amber-50 text-amber-800 border-amber-200',
  info: 'bg-blue-50 text-blue-700 border-blue-200',
};

const DOT_TONES = {
  neutral: 'bg-slate-400',
  ok: 'bg-green-600',
  danger: 'bg-red-600',
  warn: 'bg-amber-500',
  info: 'bg-blue-600',
};

export default function Badge({ tone = 'neutral', dot = false, icon = null, className = '', children }) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-semibold leading-5 tabular-nums whitespace-nowrap ${TONES[tone] || TONES.neutral} ${className}`.trim()}
    >
      {dot && <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${DOT_TONES[tone] || DOT_TONES.neutral}`} />}
      {icon}
      {children}
    </span>
  );
}
