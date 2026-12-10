import { useEffect, useId, useRef } from 'react';
import { X } from 'lucide-react';
import Tooltip from './Tooltip.jsx';

/**
 * Accessible slide-over Sheet/Drawer for creating and editing records.
 * Supports Escape close, backdrop click, and initial focus management.
 */
export default function Sheet({
  open,
  onClose,
  title,
  description = '',
  children,
  footer = null,
  widthClass = 'max-w-md',
}) {
  const titleId = useId();
  const descriptionId = useId();
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    const previousFocus = document.activeElement;
    const frame = requestAnimationFrame(() => {
      const target = panelRef.current?.querySelector('[data-sheet-autofocus]:not(:disabled)')
        || panelRef.current?.querySelector('input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)');
      if (target && typeof target.focus === 'function') target.focus();
      else panelRef.current?.focus();
    });
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', onKeyDown);
      if (previousFocus && typeof previousFocus.focus === 'function') {
        previousFocus.focus();
      }
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end print:hidden" role="presentation">
      <div
        aria-hidden="true"
        className="fixed inset-0 bg-slate-900/40 transition-opacity"
        onClick={() => onClose?.()}
      />
      <section
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
        className={`relative z-10 flex h-full w-full ${widthClass} flex-col border-l border-slate-200 bg-white shadow-xl`}
      >
        <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-5 py-4">
          <div className="min-w-0 space-y-0.5">
            <h2 id={titleId} className="m-0 text-base font-semibold text-slate-900">
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className="m-0 text-xs text-slate-600">
                {description}
              </p>
            )}
          </div>
          <Tooltip content="Cerrar panel (Esc)" side="bottom">
            <button
              type="button"
              aria-label="Cerrar panel"
              onClick={() => onClose?.()}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] border border-transparent text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </header>
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {children}
        </div>
        {footer && (
          <footer className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3.5">
            {footer}
          </footer>
        )}
      </section>
    </div>
  );
}
