import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { Spinner, ErrorBox, Empty, Avatar } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

export default function Ranking() {
  const [params, setParams] = useSearchParams();
  const circuits = useLoad(() => publicApi.get('/public/circuits').then((r) => r.data), []);
  const [query, setQuery] = useState('');
  const circuitId = Number(params.get('circuito')) || null;
  const categoryId = Number(params.get('categoria')) || null;

  useEffect(() => {
    if (!circuits.data?.length || (circuitId && categoryId)) return;
    const c = circuits.data.find((x) => x.status === 'ACTIVE') || circuits.data[0];
    if (c?.categories[0]) setParams({ circuito: c.id, categoria: c.categories[0].id }, { replace: true });
  }, [circuits.data, circuitId, categoryId, setParams]);

  const circuit = circuits.data?.find((c) => c.id === circuitId);
  const ranking = useLoad(
    () => (circuitId && categoryId ? publicApi.get(`/public/rankings?circuitId=${circuitId}&categoryId=${categoryId}`).then((r) => r.data) : Promise.resolve([])),
    [circuitId, categoryId]
  );
  const rows = (ranking.data || []).filter((r) => !query || r.athlete.fullName.toLowerCase().includes(query.toLowerCase()));
  const ranked = (ranking.data || []).filter((r) => r.position);
  const podium = query ? [] : ranked.slice(0, 3);

  return (
    <>
      <PortalHero title="Ranking" subtitle={circuit ? circuit.name : 'Pontuação acumulada nas etapas do circuito.'}>
        {circuits.data?.length > 1 && (
          <label className="mt-5 block max-w-xs">
            <span className="sr-only">Circuito</span>
            <select
              className="input border-white/20 bg-white/10 text-white"
              value={circuitId || ''}
              onChange={(e) => {
                const c = circuits.data.find((x) => x.id === Number(e.target.value));
                setParams({ circuito: c.id, categoria: c.categories[0]?.id || '' });
              }}
            >
              {circuits.data.map((c) => (
                <option key={c.id} value={c.id} className="text-ink">
                  {c.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {circuit && (
          <div className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1" role="tablist" aria-label="Categorias">
            {circuit.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={c.id === categoryId}
                onClick={() => setParams({ circuito: circuitId, categoria: c.id })}
                className={`shrink-0 rounded-full px-4 py-2 text-sm font-semibold ${c.id === categoryId ? 'bg-brand-2 text-ink' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </PortalHero>

      <div className="mx-auto max-w-6xl px-4">
        {circuits.loading || ranking.loading ? (
          <Spinner />
        ) : circuits.error || ranking.error ? (
          <div className="py-8">
            <ErrorBox message={circuits.error || ranking.error} onRetry={ranking.reload} />
          </div>
        ) : !circuits.data.length ? (
          <div className="py-8">
            <Empty title="Nenhum circuito publicado ainda" />
          </div>
        ) : (
          <>
            {podium.length >= 3 && (
              <ol className="mt-8 grid grid-cols-3 items-end gap-2 sm:gap-4" aria-label="Pódio">
                {[podium[1], podium[0], podium[2]].map((r) => (
                  <li key={r.id} className="text-center">
                    <Link to={`/atletas/${r.athlete.id}`} className="group flex flex-col items-center">
                      <Avatar name={r.athlete.fullName} src={r.athlete.photoUrl} size={r.position === 1 ? 84 : 64} ring="var(--arena-secondary)" />
                      <span className="mt-2 line-clamp-2 text-sm font-semibold group-hover:underline">{r.athlete.nickname || r.athlete.fullName}</span>
                      <span className="text-xs text-muted tabular-nums">{r.totalPoints} pts</span>
                    </Link>
                    <div
                      className={`mt-3 flex items-start justify-center rounded-t-2xl pt-3 font-display text-3xl font-extrabold ${
                        r.position === 1 ? 'h-28 bg-brand-2 text-ink' : r.position === 2 ? 'h-20 bg-brand text-white' : 'h-14 bg-accent text-ink'
                      }`}
                    >
                      {r.position}º
                    </div>
                  </li>
                ))}
              </ol>
            )}

            <div className="mt-8 mb-3 flex items-center gap-2">
              <div className="relative max-w-xs flex-1">
                <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
                <input className="input pl-9" placeholder="Buscar atleta" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar atleta" />
              </div>
            </div>
            {rows.length === 0 ? (
              <Empty title={query ? 'Nenhum atleta com esse nome' : 'Ranking ainda vazio'}>{!query && 'Os pontos entram quando a primeira etapa for homologada.'}</Empty>
            ) : (
              <div className="card overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th className="w-12">Pos.</th>
                      <th>Atleta</th>
                      <th className="text-right">Pontos</th>
                      <th className="hidden text-center sm:table-cell">Etapas</th>
                      <th className="hidden text-center sm:table-cell">V-D</th>
                      <th className="hidden text-center md:table-cell">Melhor</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td className="font-display text-lg font-extrabold">{r.position ?? '–'}</td>
                        <td>
                          <Link to={`/atletas/${r.athlete.id}`} className="flex items-center gap-3 hover:underline">
                            <Avatar name={r.athlete.fullName} src={r.athlete.photoUrl} size={32} />
                            <span className="font-semibold">{r.athlete.fullName}</span>
                          </Link>
                        </td>
                        <td className="text-right font-display font-bold tabular-nums">{r.totalPoints}</td>
                        <td className="hidden text-center tabular-nums sm:table-cell">{r.stagesPlayed}</td>
                        <td className="hidden text-center tabular-nums sm:table-cell">
                          {r.wins}-{r.losses}
                        </td>
                        <td className="hidden text-center md:table-cell">{r.bestPlacement ? `${r.bestPlacement}º` : '–'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {ranking.data?.some((r) => !r.position) && (
              <p className="mt-3 text-xs text-muted">Atletas sem posição ainda não completaram o mínimo de etapas do circuito.</p>
            )}
          </>
        )}
      </div>
    </>
  );
}
