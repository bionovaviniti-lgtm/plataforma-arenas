import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { dateTimeBR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty } from '../../components/ui.jsx';

export default function Audit() {
  const [page, setPage] = useState(1);
  const logs = useLoad(() => api.get(`/admin/audit-logs?page=${page}&pageSize=50`).then((r) => r.data), [page]);
  return (
    <>
      <PageHeader title="Histórico de ações" subtitle="Quem fez o quê e quando. Ações do suporte da plataforma aparecem com [suporte]." />
      {logs.loading ? (
        <Spinner />
      ) : logs.error ? (
        <ErrorBox message={logs.error} onRetry={logs.reload} />
      ) : logs.data.items.length === 0 ? (
        <Empty title="Nada registrado ainda" />
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Quando</th>
                  <th>Quem</th>
                  <th>O que</th>
                </tr>
              </thead>
              <tbody>
                {logs.data.items.map((l) => (
                  <tr key={l.id}>
                    <td className="whitespace-nowrap text-xs text-muted">{dateTimeBR(l.createdAt)}</td>
                    <td className="whitespace-nowrap">{l.user?.name || 'Sistema'}</td>
                    <td>{l.summary || `${l.action} ${l.entity}`}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <button type="button" className="btn-ghost btn-sm" disabled={page === 1} onClick={() => setPage(page - 1)}>
              Mais recentes
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={page * 50 >= logs.data.total} onClick={() => setPage(page + 1)}>
              Mais antigas
            </button>
          </div>
        </>
      )}
    </>
  );
}
