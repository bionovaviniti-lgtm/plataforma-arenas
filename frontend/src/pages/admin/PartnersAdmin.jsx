import { ExternalLink, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { dayLabel, phoneBR, SPORTS, LEVELS, LOOKING_FOR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Badge, AsyncButton } from '../../components/ui.jsx';

const STATUS = { ACTIVE: ['Publicado', 'green'], CLOSED: ['Encontrou', 'blue'], REMOVED: ['Removido pela arena', 'gray'] };

export default function PartnersAdmin() {
  const toast = useToast();
  const list = useLoad(() => api.get('/admin/partners').then((r) => r.data), []);
  return (
    <>
      <PageHeader
        title="Mural de parceiros"
        subtitle="Anúncios de quem procura dupla, adversários ou alguém para completar o jogo. Remova o que não for adequado."
        actions={
          <a className="btn-ghost" href="/parceiros" target="_blank" rel="noreferrer">
            <ExternalLink className="size-4" /> Ver no portal
          </a>
        }
      />
      {list.loading ? (
        <Spinner />
      ) : list.error ? (
        <ErrorBox message={list.error} onRetry={list.reload} />
      ) : list.data.length === 0 ? (
        <Empty title="Nenhum anúncio ainda">Divulgue o mural no Instagram e no grupo da arena: os atletas publicam pelo portal, sem login.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quem</th>
                <th>Procura</th>
                <th>Mensagem</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {list.data.map((p) => (
                <tr key={p.id}>
                  <td className="whitespace-nowrap text-sm">
                    {dayLabel(p.date)}
                    <span className="block text-xs text-muted">{p.time}</span>
                  </td>
                  <td>
                    <p className="font-semibold">{p.name}</p>
                    <p className="text-xs text-muted">{phoneBR(p.whatsapp)}</p>
                  </td>
                  <td className="text-sm">
                    {LOOKING_FOR[p.lookingFor]}
                    <span className="block text-xs text-muted">
                      {SPORTS[p.sport]} · {LEVELS[p.level]}
                      {p.category ? ` · ${p.category}` : ''}
                    </span>
                  </td>
                  <td className="max-w-72 text-sm text-muted">{p.message || '—'}</td>
                  <td>
                    <Badge tone={STATUS[p.status][1]}>{STATUS[p.status][0]}</Badge>
                  </td>
                  <td className="text-right">
                    {p.status === 'ACTIVE' && (
                      <AsyncButton
                        className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-700"
                        confirm={`Remover o anúncio de ${p.name} do mural?`}
                        aria-label={`Remover anúncio de ${p.name}`}
                        onClick={async () => {
                          try {
                            await api.delete(`/admin/partners/${p.id}`);
                            toast.success('Anúncio removido');
                            list.reload();
                          } catch (err) {
                            toast.fromError(err);
                          }
                        }}
                      >
                        <Trash2 className="size-4" />
                      </AsyncButton>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
