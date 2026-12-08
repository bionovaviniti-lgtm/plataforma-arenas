import { useEffect, useState } from 'react';
import { FileSpreadsheet, RefreshCw } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { PageHeader, Spinner, ErrorBox, Empty, Select, AsyncButton, Avatar } from '../../components/ui.jsx';

export default function Ranking() {
  const toast = useToast();
  const { can } = useAuth();
  const circuits = useLoad(() => api.get('/admin/circuits').then((r) => r.data), []);
  const [sel, setSel] = useState({ circuitId: '', categoryId: '' });
  useEffect(() => {
    const c = circuits.data?.find((x) => x.status === 'ACTIVE') || circuits.data?.[0];
    if (c && !sel.circuitId) setSel({ circuitId: String(c.id), categoryId: String(c.categories[0]?.id || '') });
  }, [circuits.data, sel.circuitId]);
  const circuit = circuits.data?.find((c) => c.id === Number(sel.circuitId));
  const ranking = useLoad(
    () => (sel.circuitId && sel.categoryId ? api.get(`/admin/rankings?circuitId=${sel.circuitId}&categoryId=${sel.categoryId}`).then((r) => r.data) : Promise.resolve([])),
    [sel.circuitId, sel.categoryId]
  );
  const stages = [...new Map((ranking.data || []).flatMap((r) => r.stages.map((s) => [s.stage.id, s.stage]))).values()];

  return (
    <>
      <PageHeader
        title="Ranking"
        subtitle="Atualizado automaticamente a cada homologação e correção."
        actions={
          <>
            {can('ADMIN', 'ORGANIZER') && (
              <AsyncButton
                className="btn-ghost"
                disabled={!sel.categoryId}
                onClick={async () => {
                  await api.post('/admin/rankings/recompute', { circuitId: Number(sel.circuitId), categoryId: Number(sel.categoryId) }).catch(toast.fromError);
                  ranking.reload();
                }}
              >
                <RefreshCw className="size-4" /> Recalcular
              </AsyncButton>
            )}
            <AsyncButton
              className="btn-primary"
              disabled={!sel.categoryId}
              onClick={() => download(`/admin/exports/ranking?circuitId=${sel.circuitId}&categoryId=${sel.categoryId}`, 'ranking.xlsx').catch(toast.fromError)}
            >
              <FileSpreadsheet className="size-4" /> Exportar Excel
            </AsyncButton>
          </>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select value={sel.circuitId} onChange={(e) => setSel({ circuitId: e.target.value, categoryId: String(circuits.data.find((c) => c.id === Number(e.target.value))?.categories[0]?.id || '') })} aria-label="Circuito">
          {(circuits.data || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select value={sel.categoryId} onChange={(e) => setSel({ ...sel, categoryId: e.target.value })} aria-label="Categoria">
          {(circuit?.categories || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      {ranking.loading ? (
        <Spinner />
      ) : ranking.error ? (
        <ErrorBox message={ranking.error} onRetry={ranking.reload} />
      ) : ranking.data.length === 0 ? (
        <Empty title="Ranking vazio">Os pontos aparecem quando uma etapa desta categoria é homologada.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th className="w-12">#</th>
                <th>Atleta</th>
                <th className="text-right">Pontos</th>
                <th className="text-center">Etapas</th>
                <th className="text-center">V-D</th>
                <th className="text-center">Melhor</th>
                {stages.map((s) => (
                  <th key={s.id} className="text-center">
                    {s.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {ranking.data.map((r) => (
                <tr key={r.athleteId}>
                  <td className="font-display font-bold">{r.position ?? '—'}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <Avatar name={r.athlete.fullName} src={r.athlete.photoUrl} size={30} />
                      <span className="font-semibold">{r.athlete.fullName}</span>
                    </div>
                  </td>
                  <td className="text-right font-display font-bold tabular-nums">{r.totalPoints}</td>
                  <td className="text-center tabular-nums">{r.stagesPlayed}</td>
                  <td className="text-center tabular-nums">
                    {r.wins}-{r.losses}
                  </td>
                  <td className="text-center">{r.bestPlacement ? `${r.bestPlacement}º` : ''}</td>
                  {stages.map((s) => {
                    const st = r.stages.find((x) => x.stage.id === s.id);
                    return (
                      <td key={s.id} className="text-center tabular-nums text-muted">
                        {st ? st.points : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
