import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';
import Tooltip from './Tooltip.jsx';

/**
 * Accessible contextual DropdownMenu for row actions.
 * Uses a fixed-position body portal so menus inside scrollable sticky-header tables are never clipped.
 * Supports Escape, ArrowUp/ArrowDown, Home/End, outside click, and disabled/danger items.
 */
export default function DropdownMenu({
  label = 'Acciones',
  tooltip = 'Más acciones',
  items = [],
  align = 'right',
  disabled = false,
}) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, ready: false });
  const menuId = useId();
  const triggerRef = useRef(null);
  const menuRef = useRef(null);

  const updatePosition = () => {
    if (!triggerRef.current || typeof window === 'undefined') return;
    const rect = triggerRef.current.getBoundingClientRect();
    const menuWidth = menuRef.current?.offsetWidth || 196;
    const menuHeight = menuRef.current?.offsetHeight || Math.min(260, items.length * 36 + 16);
    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpward = spaceBelow < menuHeight + 12 && rect.top > menuHeight + 12;
    const top = openUpward
      ? Math.max(8, rect.top - menuHeight - 6)
      : Math.min(window.innerHeight - menuHeight - 8, rect.bottom + 6);
    const rawLeft = align === 'left' ? rect.left : rect.right - menuWidth;
    const left = Math.max(8, Math.min(window.innerWidth - menuWidth - 8, rawLeft));
    setPosition({ top, left, ready: true });
  };

  useLayoutEffect(() => {
    if (!open) return;
    updatePosition();
  }, [open, align, items.length]);

  useEffect(() => {
    if (!open || typeof document === 'undefined') return undefined;
    function onPointerDown(event) {
      if (
        triggerRef.current?.contains(event.target)
        || menuRef.current?.contains(event.target)
      ) {
        return;
      }
      setOpen(false);
    }
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      }
    }
    function onScrollOrResize() {
      setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    window.addEventListener('resize', onScrollOrResize);
    window.addEventListener('scroll', onScrollOrResize, true);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('resize', onScrollOrResize);
      window.removeEventListener('scroll', onScrollOrResize, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open || !menuRef.current) return;
    const first = menuRef.current.querySelector('[role="menuitem"]:not(:disabled)');
    first?.focus();
  }, [open]);

  function onMenuKeyDown(event) {
    if (!menuRef.current) return;
    const enabled = [...menuRef.current.querySelectorAll('[role="menuitem"]:not(:disabled)')];
    if (!enabled.length) return;
    const currentIndex = enabled.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      enabled[(currentIndex + 1) % enabled.length]?.focus();
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      enabled[(currentIndex - 1 + enabled.length) % enabled.length]?.focus();
    } else if (event.key === 'Home') {
      event.preventDefault();
      enabled[0]?.focus();
    } else if (event.key === 'End') {
      event.preventDefault();
      enabled[enabled.length - 1]?.focus();
    }
  }

  const menuContent = open ? (
    <div
      id={menuId}
      ref={menuRef}
      role="menu"
      aria-label={label}
      onKeyDown={onMenuKeyDown}
      style={{
        position: 'fixed',
        top: `${position.top}px`,
        left: `${position.left}px`,
        visibility: position.ready ? 'visible' : 'hidden',
      }}
      className="z-50 min-w-48 rounded-[10px] border border-slate-200 bg-white p-1 shadow-lg print:hidden"
    >
      {items.map((item, index) => {
        if (item.type === 'separator') {
          return <div key={`sep-${index}`} role="separator" className="my-1 h-px bg-slate-200" />;
        }
        const Icon = item.icon || null;
        const tone = item.danger
          ? 'text-red-700 hover:bg-red-50 focus:bg-red-50'
          : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900 focus:bg-slate-100';
        return (
          <button
            key={item.key || item.label}
            type="button"
            role="menuitem"
            disabled={item.disabled}
            onClick={() => {
              setOpen(false);
              item.onSelect?.();
            }}
            className={`flex w-full items-center gap-2 rounded-[7px] px-2.5 py-2 text-left text-xs font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-45 ${tone}`}
          >
            {Icon && <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
            <span className="truncate">{item.label}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  return (
    <div className="relative inline-flex">
      <Tooltip content={tooltip} disabled={open || disabled}>
        <button
          ref={triggerRef}
          type="button"
          disabled={disabled}
          aria-label={label}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-controls={open ? menuId : undefined}
          onClick={() => setOpen(previous => !previous)}
          className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:cursor-not-allowed disabled:opacity-50 cursor-pointer"
        >
          <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
        </button>
      </Tooltip>
      {menuContent && (typeof document !== 'undefined' ? createPortal(menuContent, document.body) : menuContent)}
    </div>
  );
}
