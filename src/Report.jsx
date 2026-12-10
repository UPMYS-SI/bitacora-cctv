import { groupEntries, summarize } from './domain.mjs';

export default function Report({ review }) {
  const totals = summarize(review.entries);
  const incidents = review.entries.filter(entry => entry.status === 'failure');
  return <article className="report panel space-y-6" aria-label="Reporte diario validado">
    <header className="report-header">
      <div className="space-y-1">
        <p className="report-eyebrow">Bitácora de videovigilancia · Validada</p>
        <h2 className="report-title">Reporte diario · {review.reviewDate}</h2>
        <p className="report-meta">Responsable: <strong>{review.responsible}</strong></p>
      </div>
      <p className="report-timestamp">Registro: {new Date(review.createdAt).toLocaleString('es')}</p>
    </header>
    <section aria-label="Resumen general" className="grid grid-cols-3 gap-3">
      <div className="stat"><strong>{totals.total}</strong><span>Cámaras</span></div>
      <div className="stat"><strong>{totals.ok}</strong><span>OK</span></div>
      <div className="stat"><strong>{totals.failures}</strong><span>Fallas</span></div>
    </section>
    {groupEntries(review.entries).map(building => <section key={building.id} className="space-y-3">
      <h3 className="report-building">{building.name}</h3>
      {building.nvrs.map(nvr => <section className="mb-4" key={nvr.id}>
        <h4 className="report-nvr">{nvr.name} <span className="report-nvr-meta">· {nvr.entries.length} cámaras · {summarize(nvr.entries).failures} fallas</span></h4>
        <table className="w-full border-collapse text-left text-sm">
          <thead><tr><th>Cámara</th><th>Estado</th><th>Observación</th></tr></thead>
          <tbody>{nvr.entries.map(entry => <tr key={entry.cameraId}>
            <td>
              <div className="cell-strong">{entry.cameraName}</div>
              {(entry.cameraIp || entry.cameraLocation) && (
                <div className="report-camera-meta">
                  {[entry.cameraIp, entry.cameraLocation].filter(Boolean).join(' · ')}
                </div>
              )}
            </td>
            <td><span className={`pill-count ${entry.status === 'ok' ? 'pill-ok' : 'pill-danger'}`}>{entry.status === 'ok' ? 'OK' : 'FALLA'}</span></td>
            <td className="whitespace-pre-wrap cell-secondary">{entry.observation || '—'}</td>
          </tr>)}</tbody>
        </table>
      </section>)}
    </section>)}
    <section className="report-incidents">
      <h3 className="report-building mb-2">Incidencias · {incidents.length}</h3>
      {incidents.length ? <ul className="space-y-2 text-sm cell-secondary">{incidents.map(entry => <li key={entry.cameraId}>
        <strong>{entry.buildingName} / {entry.nvrName} / {entry.cameraName}{entry.cameraIp ? ` (${entry.cameraIp})` : ''}:</strong> {entry.observation || 'Sin observación'}
      </li>)}</ul> : <p className="muted text-sm">Sin incidencias registradas.</p>}
    </section>
    <footer className="signatures grid grid-cols-2 gap-10 pt-12 text-center text-sm">
      <div className="signature-line">{review.responsible}<br />Firma del responsable</div>
      <div className="signature-line">Nombre y firma de supervisión</div>
    </footer>
  </article>;
}
