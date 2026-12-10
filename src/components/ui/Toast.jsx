import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';

const TONE_STYLES = {
  success: {
    box: 'border-green-200 bg-white text-slate-900',
    iconWrap: 'bg-green-50 text-green-700 border-green-200',
    Icon: CheckCircle2,
  },
  error: {
    box: 'border-red-200 bg-white text-slate-900',
    iconWrap: 'bg-red-50 text-red-700 border-red-200',
    Icon: AlertCircle,
  },
  info: {
    box: 'border-blue-200 bg-white text-slate-900',
    iconWrap: 'bg-blue-50 text-blue-700 border-blue-200',
    Icon: Info,
  },
};

export default function ToastViewport({ toasts = [], onDismiss }) {
  if (!toasts.length) return null;
  return (
    <div
      aria-label="Notificaciones"
      className="pointer-events-none fixed right-4 top-4 z-50 flex w-full max-w-sm flex-col gap-2 sm:right-6 sm:top-5 print:hidden"
    >
      {toasts.map(toast => {
        const config = TONE_STYLES[toast.tone] || TONE_STYLES.info;
        const Icon = config.Icon;
        return (
          <div
            key={toast.id}
            role={toast.tone === 'error' ? 'alert' : 'status'}
            aria-live={toast.tone === 'error' ? 'assertive' : 'polite'}
            className={`pointer-events-auto flex items-start gap-2.5 rounded-[10px] border px-3.5 py-3 shadow-md ${config.box}`}
          >
            <span aria-hidden="true" className={`mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[7px] border ${config.iconWrap}`}>
              <Icon className="h-3.5 w-3.5" />
            </span>
            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="m-0 text-sm font-medium leading-snug text-slate-900">{toast.title}</p>
              {toast.description && <p className="m-0 text-xs text-slate-600">{toast.description}</p>}
            </div>
            <button
              type="button"
              aria-label="Cerrar notificación"
              onClick={() => onDismiss?.(toast.id)}
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700 cursor-pointer"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        );
      })}
    </div>
  );
}
