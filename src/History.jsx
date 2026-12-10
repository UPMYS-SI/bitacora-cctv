import {
  AlertTriangle,
  CheckCircle2,
  ClipboardList,
  Download,
  FileText,
  Filter,
  Printer,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { formatDate } from './ux.mjs';
import PageHeader from './components/ui/PageHeader.jsx';
import Button from './components/ui/Button.jsx';
import Badge from './components/ui/Badge.jsx';
import { Card, StatCard } from './components/ui/Card.jsx';
import EmptyState from './components/ui/EmptyState.jsx';
import Tooltip from './components/ui/Tooltip.jsx';

export default function History({
  reviews = [],
  filteredReviews = [],
  months = [],
  query,
  month,
  onlyFailures,
  busy = false,
  onQueryChange,
  onMonthChange,
  onToggleOnlyFailures,
  onClearFilters,
  onRefresh,
  onExportCsv,
  onOpenReport,
  onPrintReview,
}) {
  const filtersActive = Boolean(query.trim() || month || onlyFailures);
  const reviewsWithFailures = filteredReviews.filter(item => Number(item.failures) > 0).length;
  const totalIncidents = filteredReviews.reduce((sum, item) => sum + (Number(item.failures) || 0), 0);

  return (
    <section className="space-y-5" aria-label="Historial de revisiones">
      <PageHeader
        title="Historial de revisiones"
        description="Consulta registros diarios inmutables, incidencias reportadas y exporta reportes en CSV o A4."
        badge={
          <Badge tone="neutral">
            {reviews.length} {reviews.length === 1 ? 'registro' : 'registros'}
          </Badge>
        }
        actions={
          <>
            <Button
              variant="secondary"
              disabled={!filteredReviews.length}
              onClick={onExportCsv}
            >
              <Download className="h-4 w-4" aria-hidden="true" />
              <span>Exportar CSV</span>
            </Button>
            <Button
              variant="secondary"
              disabled={busy}
              onClick={onRefresh}
            >
              <RefreshCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>{busy ? 'Cargando…' : 'Actualizar historial'}</span>
            </Button>
          </>
        }
      />

      {!reviews.length ? (
        <EmptyState
          icon={ClipboardList}
          title="Todavía no hay revisiones validadas"
          description="Cuando valides la revisión del día aparecerá registrada aquí de forma permanente."
        />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3" aria-label="Resumen del historial filtrado">
            <StatCard
              label={filtersActive ? 'Revisiones filtradas' : 'Revisiones validadas'}
              value={filteredReviews.length}
              hint={filtersActive ? `de ${reviews.length}` : ''}
              icon={ClipboardList}
              tone="neutral"
            />
            <StatCard
              label="Revisiones con incidencias"
              value={reviewsWithFailures}
              icon={AlertTriangle}
              tone={reviewsWithFailures > 0 ? 'warn' : 'ok'}
            />
            <StatCard
              label="Incidencias acumuladas"
              value={totalIncidents}
              icon={totalIncidents > 0 ? AlertTriangle : CheckCircle2}
              tone={totalIncidents > 0 ? 'danger' : 'ok'}
            />
          </div>

          <Card className="p-3.5" aria-label="Buscar y filtrar historial">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="relative flex-1 min-w-0 max-w-md">
                <label className="sr-only" htmlFor="history-search">Buscar en el historial</label>
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" aria-hidden="true" />
                <input
                  id="history-search"
                  type="search"
                  autoComplete="off"
                  value={query}
                  placeholder="Buscar por responsable o fecha…"
                  onChange={event => onQueryChange(event.target.value)}
                  className="ui-input pl-9 pr-16"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Limpiar búsqueda"
                    onClick={() => onQueryChange('')}
                    className="absolute right-2 top-1/2 inline-flex -translate-y-1/2 items-center gap-1 rounded-[6px] px-2 py-1 text-xs font-medium text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
                  >
                    <X className="h-3 w-3" aria-hidden="true" />
                    <span>Limpiar</span>
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600">
                  <span>Mes</span>
                  <select
                    aria-label="Filtrar por mes"
                    value={month}
                    onChange={event => onMonthChange(event.target.value)}
                    className="ui-select w-auto min-w-40"
                  >
                    <option value="">Todos los meses</option>
                    {months.map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </label>

                <Button
                  variant="secondary"
                  aria-pressed={onlyFailures}
                  onClick={onToggleOnlyFailures}
                >
                  <Filter className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Solo con fallas</span>
                </Button>

                {filtersActive && (
                  <Button variant="ghost" size="sm" onClick={onClearFilters}>
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Limpiar filtros</span>
                  </Button>
                )}
              </div>
            </div>
          </Card>

          {!filteredReviews.length ? (
            <EmptyState
              role="status"
              icon={Search}
              title="Sin revisiones con esos filtros"
              description="Ajusta la búsqueda, el mes o el filtro de fallas para consultar otros registros."
              action={
                <Button variant="secondary" onClick={onClearFilters}>
                  Limpiar filtros
                </Button>
              }
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
                <h2 className="m-0 text-sm font-semibold text-slate-900">Registros validados</h2>
                <span className="text-xs font-medium tabular-nums text-slate-500">
                  {filteredReviews.length} de {reviews.length}
                </span>
              </div>
              <div className="data-table-scroll">
                <table className="inv-table">
                  <thead>
                    <tr>
                      <th scope="col">Fecha</th>
                      <th scope="col">Responsable</th>
                      <th scope="col">Cámaras</th>
                      <th scope="col">Estado / Fallas</th>
                      <th scope="col" className="text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredReviews.map(review => {
                      const hasFailures = Number(review.failures) > 0;
                      const okCount = Math.max(0, (Number(review.total) || 0) - (Number(review.failures) || 0));
                      return (
                        <tr key={review.id}>
                          <td className="whitespace-nowrap">
                            <div className="font-medium text-slate-900">{formatDate(review.reviewDate)}</div>
                            <div className="font-mono text-xs text-slate-500">{review.reviewDate}</div>
                          </td>
                          <td className="text-slate-700 font-medium">{review.responsible}</td>
                          <td className="tabular-nums whitespace-nowrap text-slate-700">
                            <span>{review.total}</span>
                            <span className="ml-1.5 text-xs text-slate-500">({okCount} OK)</span>
                          </td>
                          <td className="whitespace-nowrap">
                            {hasFailures ? (
                              <span className="pill-count pill-danger">
                                {review.failures} {review.failures === 1 ? 'falla' : 'fallas'}
                              </span>
                            ) : (
                              <span className="pill-count pill-ok">Sin fallas</span>
                            )}
                          </td>
                          <td className="text-right whitespace-nowrap">
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <Button
                                variant="secondary"
                                size="sm"
                                disabled={busy}
                                onClick={() => onOpenReport(review.id)}
                              >
                                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Abrir reporte</span>
                              </Button>
                              <Tooltip content="Imprimir reporte A4">
                                <Button
                                  variant="secondary"
                                  size="icon"
                                  disabled={busy}
                                  aria-label={`Imprimir reporte del ${formatDate(review.reviewDate)}`}
                                  onClick={() => onPrintReview(review.id)}
                                >
                                  <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                                </Button>
                              </Tooltip>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </>
      )}
    </section>
  );
}
