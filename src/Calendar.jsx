import { useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CalendarDays,
  CalendarPlus,
  CalendarX2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  FileText,
  Printer,
} from 'lucide-react';
import { buildMonthCalendar } from './control.mjs';
import { formatDate } from './ux.mjs';
import PageHeader from './components/ui/PageHeader.jsx';
import Button from './components/ui/Button.jsx';
import Badge from './components/ui/Badge.jsx';
import { Card, StatCard } from './components/ui/Card.jsx';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

const LEGEND = [
  { key: 'ok', label: 'Completada OK', swatch: 'border-green-400 bg-green-100' },
  { key: 'failure', label: 'Con fallas', swatch: 'border-red-400 bg-red-100' },
  { key: 'extraordinary', label: 'Extraordinaria', swatch: 'border-blue-400 bg-blue-100' },
  { key: 'missed', label: 'Faltante', swatch: 'border-dashed border-red-400 bg-white' },
  { key: 'today', label: 'Hoy pendiente', swatch: 'border-amber-400 bg-amber-100' },
  { key: 'scheduled', label: 'Programada', swatch: 'border-slate-300 bg-slate-100' },
];

const CELL_STYLES = {
  ok: 'border-green-300 bg-green-50 text-green-900 hover:bg-green-100',
  failure: 'border-red-300 bg-red-50 text-red-900 hover:bg-red-100',
  extraordinary: 'border-blue-300 bg-blue-50 text-blue-900 hover:bg-blue-100',
  missed: 'border-dashed border-red-300 bg-white text-red-700 hover:bg-red-50',
  today: 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100',
  scheduled: 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
  other: 'border-slate-100 bg-white text-slate-500 hover:bg-slate-50',
};

const CLASSIFICATIONS = {
  ok: { label: 'Programada L·Mi·V', tone: 'info' },
  failure: { label: 'Programada L·Mi·V', tone: 'info' },
  extraordinary: { label: 'Extraordinaria', tone: 'info' },
  today: { label: 'Hoy pendiente', tone: 'warn' },
  missed: { label: 'Faltante L·Mi·V', tone: 'danger' },
  scheduled: { label: 'Programada L·Mi·V', tone: 'info' },
  other: { label: 'Sin programación', tone: 'neutral' },
};

function monthOf(isoDate) {
  const [year, month] = String(isoDate || '').split('-').map(Number);
  if (Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12) return { year, month };
  return null;
}

function safeCursor(initialDate, todayDate) {
  if (monthOf(initialDate)) return monthOf(initialDate);
  if (monthOf(todayDate)) return monthOf(todayDate);
  const now = new Date();
  return { year: now.getFullYear(), month: now.getMonth() + 1 };
}

function shiftMonth(cursor, delta) {
  const total = cursor.year * 12 + (cursor.month - 1) + delta;
  const year = Math.floor(total / 12);
  return { year, month: total - year * 12 + 1 };
}

function sameMonth(cursor, month) {
  return Boolean(month) && cursor.year === month.year && cursor.month === month.month;
}

function defaultSelection(calendar, today) {
  const days = calendar.weeks.flat().filter(Boolean);
  if (today && days.some(cell => cell.date === today)) return today;
  const reviewed = days.filter(cell => cell.review).map(cell => cell.date).sort();
  return reviewed.length ? reviewed[reviewed.length - 1] : null;
}

function sentenceCase(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : '';
}

function reviewFailures(review) {
  return Number(review?.failures) || 0;
}

function reviewTotal(review) {
  return Number(review?.total) || 0;
}

function dayKind(cell) {
  if (cell.review) {
    if (!cell.scheduled) return 'extraordinary';
    return reviewFailures(cell.review) > 0 ? 'failure' : 'ok';
  }
  if (cell.state === 'today-pending') return 'today';
  if (cell.state === 'missed') return 'missed';
  if (cell.state === 'scheduled-future') return 'scheduled';
  return 'other';
}

function cellLabel(kind, review) {
  if (kind === 'ok') return 'Validado OK';
  if (kind === 'failure') return `Con fallas · ${reviewFailures(review)}`;
  if (kind === 'extraordinary') return 'Extraordinaria';
  if (kind === 'missed') return 'Faltante';
  if (kind === 'today') return 'Hoy pendiente';
  if (kind === 'scheduled') return 'Programada';
  return '';
}

function statusDescription(kind, review) {
  if (kind === 'ok') return 'revisión programada validada sin fallas';
  if (kind === 'failure') {
    const count = reviewFailures(review);
    return `revisión programada validada con ${count} ${count === 1 ? 'falla' : 'fallas'}`;
  }
  if (kind === 'extraordinary') return 'revisión extraordinaria validada fuera de lunes, miércoles y viernes';
  if (kind === 'missed') return 'revisión programada faltante';
  if (kind === 'today') return 'revisión de hoy pendiente de validación';
  if (kind === 'scheduled') return 'revisión programada pendiente';
  return 'sin revisión programada ni registrada';
}

function DayCell({ cell, selected, onSelect }) {
  const kind = dayKind(cell);
  const label = cellLabel(kind, cell.review);
  const failures = reviewFailures(cell.review);
  return (
    <button
      type="button"
      onClick={() => onSelect(cell.date)}
      aria-pressed={selected}
      aria-label={`${formatDate(cell.date)} — ${statusDescription(kind, cell.review)}`}
      className={`flex h-full min-h-[72px] w-full cursor-pointer flex-col items-start gap-1 rounded-[10px] border p-1.5 text-left transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB] sm:min-h-[84px] sm:p-2 ${CELL_STYLES[kind]} ${selected ? 'ring-2 ring-[#2563EB] ring-offset-1' : ''}`.trim()}
    >
      <span className="flex w-full items-center justify-between gap-1">
        <span className="text-sm font-semibold leading-none tabular-nums">{cell.day}</span>
        {cell.scheduled && (
          <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-current opacity-30" />
        )}
      </span>
      {label && (
        <span className="text-[10px] font-semibold leading-tight break-words sm:text-[11px]">{label}</span>
      )}
      {kind === 'extraordinary' && failures > 0 && (
        <span className="text-[10px] font-medium leading-tight text-red-700">Con fallas · {failures}</span>
      )}
    </button>
  );
}

function DetailRow({ label, children }) {
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <dt className="text-slate-500">{label}</dt>
      <dd className="m-0 font-medium text-slate-900 tabular-nums">{children}</dd>
    </div>
  );
}

function EmptyDetail() {
  return (
    <p className="m-0 text-sm text-slate-600">
      Selecciona una fecha en el calendario para consultar su estado y detalle de revisión.
    </p>
  );
}

function SelectedDateDetail({ cell, onOpenReview, onPrintReview, onGoToCapture }) {
  if (!cell) return <EmptyDetail />;
  const kind = dayKind(cell);
  const classification = CLASSIFICATIONS[kind] || CLASSIFICATIONS.other;
  const review = cell.review;
  const failures = reviewFailures(review);
  const okCount = Math.max(reviewTotal(review) - failures, 0);
  return (
    <div className="space-y-3.5">
      <div className="space-y-2">
        <p className="m-0 text-sm font-semibold text-slate-900">{sentenceCase(formatDate(cell.date))}</p>
        <div className="flex flex-wrap items-center gap-2">
          <code className="rounded-[6px] bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">{cell.date}</code>
          <Badge tone={classification.tone}>{classification.label}</Badge>
          {review && (
            <Badge tone={failures > 0 ? 'danger' : 'ok'}>
              {failures > 0 ? `Con fallas · ${failures}` : 'Validado OK'}
            </Badge>
          )}
        </div>
      </div>

      {review && (
        <>
          <dl className="m-0 space-y-2 border-t border-slate-200 pt-3">
            <DetailRow label="Responsable">{review.responsible || 'Sin definir'}</DetailRow>
            <DetailRow label="Cámaras">{reviewTotal(review)}</DetailRow>
            <DetailRow label="OK">{okCount}</DetailRow>
            <DetailRow label="Fallas">
              <Badge tone={failures > 0 ? 'danger' : 'ok'}>{failures}</Badge>
            </DetailRow>
          </dl>
          <div className="flex flex-col gap-2 border-t border-slate-200 pt-3">
            <Button variant="primary" onClick={() => onOpenReview?.(review.id)}>
              <FileText className="h-4 w-4" aria-hidden="true" />
              <span>Abrir reporte completo</span>
            </Button>
            {onPrintReview && (
              <Button variant="secondary" onClick={() => onPrintReview(review.id)}>
                <Printer className="h-4 w-4" aria-hidden="true" />
                <span>Imprimir reporte</span>
              </Button>
            )}
          </div>
        </>
      )}

      {!review && kind === 'today' && (
        <div className="space-y-3 border-t border-slate-200 pt-3">
          <p className="m-0 text-sm text-slate-600">
            La revisión de hoy todavía está pendiente de validación. Al confirmarla aparecerá aquí con su estado definitivo.
          </p>
          {onGoToCapture && (
            <Button variant="primary" onClick={onGoToCapture}>
              <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
              <span>Ir a Revisión del día</span>
            </Button>
          )}
        </div>
      )}

      {!review && kind === 'missed' && (
        <p className="m-0 border-t border-slate-200 pt-3 text-sm text-slate-600">
          No se registró ninguna revisión en esta fecha programada de lunes, miércoles o viernes.
        </p>
      )}

      {!review && kind === 'scheduled' && (
        <p className="m-0 border-t border-slate-200 pt-3 text-sm text-slate-600">
          Día programado de revisión (lunes, miércoles o viernes). Aún no tiene un registro validado.
        </p>
      )}

      {!review && kind === 'other' && (
        <p className="m-0 border-t border-slate-200 pt-3 text-sm text-slate-600">
          Esta fecha no forma parte de la programación de lunes, miércoles y viernes y no tiene una revisión extraordinaria registrada.
        </p>
      )}
    </div>
  );
}

export default function Calendar({
  reviews = [],
  todayDate,
  initialDate,
  onOpenReview,
  onPrintReview,
  onGoToCapture,
}) {
  const today = monthOf(todayDate) ? todayDate : null;
  const [cursor, setCursor] = useState(() => safeCursor(initialDate, todayDate));
  const calendar = buildMonthCalendar(cursor.year, cursor.month, reviews, today || '');
  const [selectedDate, setSelectedDate] = useState(() => defaultSelection(calendar, today));
  const { summary } = calendar;
  const current = monthOf(today);
  const selectedCell = selectedDate
    ? calendar.weeks.flat().find(cell => cell && cell.date === selectedDate) || null
    : null;

  function goToMonth(target) {
    setCursor(target);
    setSelectedDate(defaultSelection(buildMonthCalendar(target.year, target.month, reviews, today || ''), today));
  }

  const scheduledTone = summary.completedScheduled > 0 && summary.completedScheduled >= summary.scheduledElapsed ? 'ok' : 'neutral';

  return (
    <section className="space-y-5" aria-label="Calendario de revisiones">
      <PageHeader
        title="Calendario de revisiones"
        description="Seguimiento mensual del calendario institucional lunes, miércoles y viernes."
        badge={<Badge tone="info">Programación L·Mi·V</Badge>}
        actions={
          <>
            <Button variant="secondary" onClick={() => goToMonth(shiftMonth(cursor, -1))}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
              <span>Mes anterior</span>
            </Button>
            <Button
              variant="secondary"
              disabled={!current || sameMonth(cursor, current)}
              onClick={() => { if (current) goToMonth(current); }}
            >
              Mes actual
            </Button>
            <Button variant="secondary" onClick={() => goToMonth(shiftMonth(cursor, 1))}>
              <span>Mes siguiente</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </>
        }
      />

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Resumen del mes">
        <StatCard
          label="Programadas cumplidas"
          value={`${summary.completedScheduled} de ${summary.scheduledElapsed}`}
          tone={scheduledTone}
          icon={CalendarCheck2}
        />
        <StatCard
          label="Faltantes L·Mi·V"
          value={summary.missedScheduled}
          tone={summary.missedScheduled > 0 ? 'danger' : 'neutral'}
          icon={CalendarX2}
        />
        <StatCard
          label="Extraordinarias"
          value={summary.exceptionalCompleted}
          tone={summary.exceptionalCompleted > 0 ? 'info' : 'neutral'}
          icon={CalendarPlus}
        />
        <StatCard
          label="Incidencias del mes"
          value={summary.totalIncidents}
          tone={summary.totalIncidents > 0 ? 'danger' : 'ok'}
          icon={AlertTriangle}
        />
      </section>

      <div className="grid gap-5 xl:grid-cols-[1fr_320px] xl:items-start">
        <Card className="p-3 sm:p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
            <div className="flex items-center gap-2.5">
              <span aria-hidden="true" className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-slate-100 text-slate-600">
                <CalendarDays className="h-4 w-4" strokeWidth={1.8} />
              </span>
              <div className="min-w-0">
                <h2 className="m-0 text-lg font-semibold tracking-tight text-slate-900">{calendar.label}</h2>
                <p className="m-0 text-xs text-slate-500">Programación institucional lunes, miércoles y viernes</p>
              </div>
            </div>
            <Badge tone="neutral">
              {summary.validatedTotal} {summary.validatedTotal === 1 ? 'revisión registrada' : 'revisiones registradas'}
            </Badge>
          </div>

          <ul className="m-0 mt-3 flex list-none flex-wrap items-center gap-x-4 gap-y-2 p-0" aria-label="Leyenda de estados">
            {LEGEND.map(item => (
              <li key={item.key} className="flex items-center gap-1.5 text-xs text-slate-600">
                <span aria-hidden="true" className={`h-3 w-3 shrink-0 rounded-[4px] border ${item.swatch}`} />
                <span>{item.label}</span>
              </li>
            ))}
          </ul>

          <table className="calendar-grid mt-3">
            <caption className="sr-only">Días del mes con estado de revisión</caption>
            <thead>
              <tr>{WEEKDAYS.map(day => <th key={day} scope="col">{day}</th>)}</tr>
            </thead>
            <tbody>
              {calendar.weeks.map((week, index) => (
                <tr key={`week-${index}`}>
                  {week.map((cell, position) => cell
                    ? (
                      <td key={cell.date}>
                        <DayCell
                          cell={cell}
                          selected={selectedDate === cell.date}
                          onSelect={setSelectedDate}
                        />
                      </td>
                    )
                    : <td key={`empty-${index}-${position}`} className="calendar-empty" />)}
                </tr>
              ))}
            </tbody>
          </table>
        </Card>

        <Card aria-label="Detalle de la fecha seleccionada" className="h-fit p-4 sm:p-5 xl:sticky xl:top-4">
          <div className="mb-3 flex items-center gap-2">
            <h3 className="m-0 text-sm font-semibold tracking-tight text-slate-900">Detalle de la fecha</h3>
            {!selectedCell && <Badge tone="neutral">Sin selección</Badge>}
          </div>
          <div aria-live="polite">
            <SelectedDateDetail
              cell={selectedCell}
              onOpenReview={onOpenReview}
              onPrintReview={onPrintReview}
              onGoToCapture={onGoToCapture}
            />
          </div>
        </Card>
      </div>
    </section>
  );
}
