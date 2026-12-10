import { useState } from 'react';
import { buildMonthCalendar } from './control.mjs';
import { formatDate } from './ux.mjs';

const WEEKDAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function monthOf(isoDate) {
  const [year, month] = String(isoDate || '').split('-').map(Number);
  if (Number.isInteger(year) && Number.isInteger(month) && month >= 1 && month <= 12) return { year, month };
  return null;
}

function shiftMonth(cursor, delta) {
  const total = cursor.year * 12 + (cursor.month - 1) + delta;
  return { year: Math.floor(total / 12), month: (total % 12) + 1 };
}

function cellLabel(cell) {
  if (cell.state === 'validated-failure') {
    const failures = Number(cell.review?.failures) || 0;
    return `Con fallas · ${failures} ${failures === 1 ? 'falla' : 'fallas'}`;
  }
  if (cell.state === 'validated-ok') return 'Validado OK';
  if (cell.state === 'missed') return 'Faltante';
  if (cell.state === 'today-pending') return 'Hoy pendiente';
  if (cell.state === 'scheduled-future') return 'Programado';
  return '';
}

function cellMark(cell) {
  if (cell.state === 'validated-ok') return '✓';
  if (cell.state === 'validated-failure') return '!';
  if (cell.state === 'missed') return '×';
  if (cell.state === 'today-pending') return '•';
  return '';
}

function DayCell({ cell, onOpenReview }) {
  const className = `calendar-cell calendar-${cell.state}${cell.scheduled ? ' calendar-scheduled' : ''}`;
  const content = <>
    <span className="calendar-day-number">{cell.day}</span>
    {cellMark(cell) && <span aria-hidden="true" className={`calendar-day-mark mark-${cell.state}`}>{cellMark(cell)}</span>}
    {cellLabel(cell) && <span className="calendar-day-tag">{cellLabel(cell)}</span>}
  </>;
  if (!cell.review) return <div className={className}>{content}</div>;
  return <button type="button" className={className} aria-label={`Abrir reporte del ${formatDate(cell.date)}`}
    onClick={() => onOpenReview?.(cell.review.id)}>{content}</button>;
}

export default function Calendar({ reviews = [], todayDate, initialDate, onOpenReview }) {
  const today = monthOf(todayDate) ? todayDate : null;
  const [cursor, setCursor] = useState(() => monthOf(initialDate) || monthOf(todayDate) || { year: 2026, month: 1 });
  const calendar = buildMonthCalendar(cursor.year, cursor.month, reviews, today || '');
  const { summary } = calendar;
  const current = today && monthOf(today);
  return <section className="space-y-4" aria-label="Calendario de revisiones">
    <div className="calendar-toolbar">
      <h2>{calendar.label}</h2>
      <div className="calendar-nav">
        <button type="button" className="secondary" onClick={() => setCursor(previous => shiftMonth(previous, -1))}>Mes anterior</button>
        <button type="button" className="secondary" disabled={!current || (current.year === cursor.year && current.month === cursor.month)}
          onClick={() => { if (current) setCursor(current); }}>Mes actual</button>
        <button type="button" className="secondary" onClick={() => setCursor(previous => shiftMonth(previous, 1))}>Mes siguiente</button>
      </div>
    </div>

    <section className="daily-stats calendar-stats" aria-label="Resumen del mes">
      <div className="stat-card-ok">
        <div className="stat-header"><span>Programadas cumplidas</span></div>
        <strong>{summary.completedScheduled} de {summary.scheduledElapsed}</strong>
      </div>
      <div className={summary.missedScheduled > 0 ? 'stat-card-danger' : 'stat-card-neutral'}>
        <div className="stat-header"><span>Faltantes L·Mi·V</span></div>
        <strong>{summary.missedScheduled}</strong>
      </div>
      <div className="stat-card-neutral">
        <div className="stat-header"><span>Extraordinarias</span></div>
        <strong>{summary.exceptionalCompleted}</strong>
      </div>
      <div className={summary.totalIncidents > 0 ? 'stat-card-danger' : 'stat-card-neutral'}>
        <div className="stat-header"><span>Incidencias del mes</span></div>
        <strong>{summary.totalIncidents}</strong>
      </div>
    </section>

    <div className="calendar-card">
      <table className="calendar-grid">
        <caption className="sr-only">Días del mes con estado de revisión</caption>
        <thead><tr>{WEEKDAYS.map(day => <th key={day} scope="col">{day}</th>)}</tr></thead>
        <tbody>{calendar.weeks.map((week, index) => <tr key={`week-${index}`}>
          {week.map((cell, position) => cell
            ? <td key={cell.date}><DayCell cell={cell} onOpenReview={onOpenReview} /></td>
            : <td key={`empty-${index}-${position}`} className="calendar-empty" />)}
        </tr>)}</tbody>
      </table>
    </div>
  </section>;
}
