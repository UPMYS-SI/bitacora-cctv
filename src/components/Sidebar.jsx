import { useEffect } from 'react';
import {
  CalendarDays,
  Cctv,
  ClipboardCheck,
  History as HistoryIcon,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Server,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import Tooltip from './ui/Tooltip.jsx';

const BADGE_CLASSES = {
  danger: 'bg-red-500/20 text-red-200 border-red-400/30',
  ok: 'bg-emerald-500/20 text-emerald-200 border-emerald-400/30',
  warn: 'bg-amber-500/20 text-amber-200 border-amber-400/30',
  neutral: 'bg-white/10 text-slate-200 border-white/10',
};

const DOT_CLASSES = {
  danger: 'bg-red-400',
  ok: 'bg-emerald-400',
  warn: 'bg-amber-400',
  neutral: 'bg-slate-400',
};

/** Neutral label for the identity source returned by /api/auth/me. */
function accessModeLabel(mode) {
  if (mode === 'cloudflare-access') return 'Cloudflare Access';
  if (mode === 'local-dev') return 'Modo local';
  return 'Sesión verificada';
}

function SidebarNavContent({
  navItems,
  tab,
  collapsed,
  disabled,
  existing,
  busy,
  responsible,
  authUser = null,
  onNavigate,
  onPrintToday,
  onToggleCollapse,
  mobile = false,
  onCloseMobile = null,
}) {
  const iconOnly = collapsed && !mobile;
  const accessEmail = authUser ? authUser.email || 'Sesión activa' : '';
  return (
    <div className="flex h-full flex-col">
      <div className={`flex items-center border-b border-[#1E3256] ${collapsed && !mobile ? 'justify-center px-2 py-3.5' : 'justify-between px-4 py-3.5'}`}>
        <a
          href="#main-content"
          onClick={() => mobile && onCloseMobile?.()}
          className="flex min-w-0 items-center gap-2.5 text-white no-underline focus-visible:rounded-[8px]"
        >
          <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#2563EB] text-white">
            <Cctv className="h-4 w-4" strokeWidth={2} />
          </span>
          {(!collapsed || mobile) && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold leading-tight tracking-tight text-white">
                Bitácora CCTV
              </span>
              <span className="block truncate text-[11px] font-medium text-slate-400">
                Control institucional
              </span>
            </span>
          )}
        </a>
        {mobile ? (
          <Tooltip content="Cerrar menú" side="bottom">
            <button
              type="button"
              aria-label="Cerrar menú de navegación"
              onClick={() => onCloseMobile?.()}
              className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-slate-300 transition-colors hover:bg-[#192B4D] hover:text-white cursor-pointer"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        ) : !collapsed && (
          <Tooltip content="Contraer barra lateral" side="right">
            <button
              type="button"
              aria-label="Contraer barra lateral"
              aria-expanded="true"
              onClick={onToggleCollapse}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] text-slate-400 transition-colors hover:bg-[#192B4D] hover:text-white cursor-pointer"
            >
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        )}
      </div>

      {!mobile && collapsed && (
        <div className="flex justify-center border-b border-[#1E3256] py-2">
          <Tooltip content="Expandir barra lateral" side="right">
            <button
              type="button"
              aria-label="Expandir barra lateral"
              aria-expanded="false"
              onClick={onToggleCollapse}
              className="inline-flex h-8 w-8 items-center justify-center rounded-[8px] text-slate-400 transition-colors hover:bg-[#192B4D] hover:text-white cursor-pointer"
            >
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
        </div>
      )}

      <nav aria-label="Secciones" className={`flex-1 space-y-1 py-3 ${collapsed && !mobile ? 'overflow-visible px-2' : 'overflow-y-auto px-3'}`}>
        {navItems.map(item => {
          const Icon = item.icon;
          const active = tab === item.key;
          const isIconOnly = collapsed && !mobile;
          const button = (
            <button
              key={item.key}
              type="button"
              disabled={disabled}
              aria-current={active ? 'page' : undefined}
              aria-label={isIconOnly ? `${item.label} (${item.badgeText})` : undefined}
              onClick={() => {
                onNavigate(item.key);
                if (mobile) onCloseMobile?.();
              }}
              className={`relative flex w-full items-center rounded-[8px] text-sm font-medium transition-colors cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 ${
                isIconOnly ? 'h-10 justify-center px-0' : 'justify-between gap-2 px-3 py-2.5'
              } ${
                active
                  ? 'bg-[#2563EB] text-white'
                  : 'text-slate-300 hover:bg-[#192B4D] hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" strokeWidth={1.85} aria-hidden="true" />
                {!isIconOnly && <span className="truncate">{item.label}</span>}
              </span>
              {!isIconOnly && (
                <span
                  className={`inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold leading-4 tabular-nums ${
                    active ? 'bg-white/15 text-white border-white/25' : BADGE_CLASSES[item.badgeTone] || BADGE_CLASSES.neutral
                  }`}
                >
                  {item.badgeText}
                </span>
              )}
              {isIconOnly && item.badgeTone !== 'neutral' && (
                <span
                  aria-hidden="true"
                  className={`absolute right-2 top-2 h-2 w-2 rounded-full ring-2 ring-[#101E38] ${DOT_CLASSES[item.badgeTone]}`}
                />
              )}
            </button>
          );
          if (!isIconOnly) return button;
          return (
            <Tooltip key={item.key} content={`${item.label} · ${item.badgeText}`} side="right" className="w-full">
              {button}
            </Tooltip>
          );
        })}
      </nav>

      <div className={`border-t border-[#1E3256] space-y-2.5 ${collapsed && !mobile ? 'p-2' : 'p-3'}`}>
        {existing && (
          collapsed && !mobile ? (
            <Tooltip content="Imprimir hoy" side="right" className="w-full">
              <button
                type="button"
                disabled={busy}
                aria-label="Imprimir hoy"
                onClick={onPrintToday}
                className="flex h-9 w-full items-center justify-center rounded-[8px] border border-[#2C4570] bg-[#192B4D] text-slate-100 transition-colors hover:bg-[#223966] disabled:opacity-50 cursor-pointer"
              >
                <Printer className="h-4 w-4" aria-hidden="true" />
              </button>
            </Tooltip>
          ) : (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                onPrintToday();
                if (mobile) onCloseMobile?.();
              }}
              className="flex h-9 w-full items-center justify-center gap-2 rounded-[8px] border border-[#2C4570] bg-[#192B4D] px-3 text-xs font-medium text-slate-100 transition-colors hover:bg-[#223966] disabled:opacity-50 cursor-pointer"
            >
              <Printer className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>Imprimir hoy</span>
            </button>
          )
        )}

        <div className={`flex items-center gap-2.5 rounded-[8px] bg-[#0B1528] px-2.5 py-2 ${collapsed && !mobile ? 'justify-center px-0' : ''}`}>
          {collapsed && !mobile ? (
            <Tooltip content={responsible.trim() || 'Sin responsable'} side="right">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#192B4D] text-slate-300">
                <User className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Tooltip>
          ) : (
            <>
              <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#192B4D] text-slate-300">
                <User className="h-3.5 w-3.5" />
              </span>
              <div className="min-w-0">
                <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">Responsable</span>
                <span className="block truncate text-xs font-medium text-slate-100">
                  {responsible.trim() || 'Sin responsable'}
                </span>
              </div>
            </>
          )}
        </div>

        {authUser && (
          iconOnly ? (
            authUser.logoutUrl ? (
              <Tooltip content="Cerrar sesión" side="right" className="w-full">
                <a
                  href={authUser.logoutUrl}
                  aria-label="Cerrar sesión"
                  className="inline-flex h-9 w-full items-center justify-center rounded-[8px] border border-[#2C4570] bg-[#192B4D] text-slate-100 transition-colors hover:bg-[#223966]"
                >
                  <LogOut className="h-4 w-4" aria-hidden="true" />
                </a>
              </Tooltip>
            ) : (
              <Tooltip content={`${accessEmail} · ${accessModeLabel(authUser.mode)}`} side="right" className="w-full">
                <span className="inline-flex h-9 w-full items-center justify-center rounded-[8px] bg-[#0B1528] text-emerald-300">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                </span>
              </Tooltip>
            )
          ) : (
            <div className="space-y-2 rounded-[8px] bg-[#0B1528] px-2.5 py-2">
              <div className="flex items-center gap-2.5">
                <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#192B4D] text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" />
                </span>
                <div className="min-w-0">
                  <span className="block text-[10px] font-medium uppercase tracking-wider text-slate-400">Cuenta</span>
                  <span title={accessEmail} className="block truncate text-xs font-medium text-slate-100">
                    {accessEmail}
                  </span>
                </div>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-medium uppercase tracking-wider text-slate-400">
                  {accessModeLabel(authUser.mode)}
                </span>
                {authUser.logoutUrl && (
                  <a
                    href={authUser.logoutUrl}
                    className="inline-flex items-center gap-1.5 rounded-[8px] border border-[#2C4570] bg-[#192B4D] px-2 py-1 text-[11px] font-medium text-slate-100 no-underline transition-colors hover:bg-[#223966]"
                  >
                    <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Cerrar sesión</span>
                  </a>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}

export default function Sidebar({
  tab,
  collapsed,
  mobileOpen,
  onToggleCollapse,
  onOpenMobile,
  onCloseMobile,
  onNavigate,
  disabled,
  busy,
  duplicate,
  validated,
  existing,
  responsible,
  missedThisMonth,
  validatedThisMonth,
  reviewsCount,
  activeCameras,
  onPrintToday,
  authUser = null,
}) {
  useEffect(() => {
    if (!mobileOpen || typeof document === 'undefined') return undefined;
    function onKeyDown(event) {
      if (event.key === 'Escape') onCloseMobile?.();
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const navItems = [
    {
      key: 'capture',
      label: 'Revisión del día',
      icon: ClipboardCheck,
      badgeText: duplicate ? 'Conflicto' : validated ? 'OK' : 'Pend.',
      badgeTone: duplicate ? 'danger' : validated ? 'ok' : 'warn',
    },
    {
      key: 'calendar',
      label: 'Calendario',
      icon: CalendarDays,
      badgeText: missedThisMonth > 0 ? `${missedThisMonth} faltan` : String(validatedThisMonth),
      badgeTone: missedThisMonth > 0 ? 'danger' : 'neutral',
    },
    {
      key: 'history',
      label: 'Historial',
      icon: HistoryIcon,
      badgeText: String(reviewsCount),
      badgeTone: 'neutral',
    },
    {
      key: 'inventory',
      label: 'Inventario',
      icon: Server,
      badgeText: String(activeCameras),
      badgeTone: 'neutral',
    },
  ];

  const activeLabel = navItems.find(item => item.key === tab)?.label || 'Reporte validado';

  return (
    <>
      {/* Desktop collapsible sidebar */}
      <aside className="saas-sidebar saas-sidebar-desktop" aria-label="Navegación principal">
        <SidebarNavContent
          navItems={navItems}
          tab={tab}
          collapsed={collapsed}
          disabled={disabled}
          existing={existing}
          busy={busy}
          responsible={responsible}
          onNavigate={onNavigate}
          onPrintToday={onPrintToday}
          onToggleCollapse={onToggleCollapse}
          authUser={authUser}
        />
      </aside>

      {/* Mobile & Tablet top header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#1E3256] bg-[#101E38] px-4 py-2.5 text-white lg:hidden">
        <div className="flex min-w-0 items-center gap-2.5">
          <Tooltip content="Abrir menú" side="bottom">
            <button
              type="button"
              aria-label="Abrir navegación"
              aria-expanded={mobileOpen}
              onClick={onOpenMobile}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] border border-[#2C4570] bg-[#192B4D] text-white cursor-pointer"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
          </Tooltip>
          <span aria-hidden="true" className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-[7px] bg-[#2563EB] text-white">
            <Cctv className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <span className="block truncate text-sm font-semibold leading-tight">Bitácora CCTV</span>
            <span className="block truncate text-[11px] text-slate-300">{activeLabel}</span>
          </div>
        </div>
        {existing && (
          <Tooltip content="Imprimir hoy" side="bottom">
            <button
              type="button"
              disabled={busy}
              aria-label="Imprimir hoy"
              onClick={onPrintToday}
              className="inline-flex h-9 items-center gap-1.5 rounded-[8px] border border-[#2C4570] bg-[#192B4D] px-2.5 text-xs font-medium text-white cursor-pointer disabled:opacity-50"
            >
              <Printer className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Imprimir hoy</span>
            </button>
          </Tooltip>
        )}
      </header>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="presentation">
          <div
            aria-hidden="true"
            className="fixed inset-0 bg-slate-900/50"
            onClick={onCloseMobile}
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label="Navegación principal móvil"
            className="relative z-10 h-full w-64 bg-[#101E38] text-white shadow-xl"
          >
            <SidebarNavContent
              navItems={navItems}
              tab={tab}
              collapsed={false}
              mobile
              disabled={disabled}
              existing={existing}
              busy={busy}
              responsible={responsible}
              onNavigate={onNavigate}
              onPrintToday={onPrintToday}
              onToggleCollapse={onToggleCollapse}
              onCloseMobile={onCloseMobile}
              authUser={authUser}
            />
          </aside>
        </div>
      )}
    </>
  );
}
