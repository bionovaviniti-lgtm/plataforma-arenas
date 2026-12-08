import { Link, useParams } from 'react-router-dom';
import { ChevronRight, MapPin } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { dateBR, STAGE_STATUS, SC_STATUS, setsText } from '../../lib/format.js';
import { Spinner, ErrorBox, Badge } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

const sideLabel = (side) => side.map((r) => r?.label).join(' + ');

export default function StagePage() {
  const { id } = useParams();
  const stage = useLoad(() => publicApi.get(`/public/stages/${id}`).then((r) => r.data), [id]);
  const results = useLoad(() => publicApi.get(`/public/results?stageId=${id}&take=20`).then((r) => r.data), [id]);
  if (stage.loading) return <Spinner />;
  if (stage.error)
    return (
      <div className="mx-auto max-w-6xl p-4">
        <ErrorBox message={stage.error} onRetry={stage.reload} />
      </div>
    );
  const s = stage.data;
  return (
    <>
      <PortalHero title={s.name} subtitle={`${s.circuit.name} · ${dateBR(s.date)}`}>
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-white/70">
          <Badge tone="brand">{STAGE_STATUS[s.status]}</Badge>
          {s.location && (
            <span className="flex items-center gap-1">
              <MapPin className="size-4" /> {s.location}
            </span>
          )}
        </div>
      </PortalHero>
      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 lg:grid-cols-[1fr_1fr]">
        <section aria-labelledby="cats">
          <h2 id="cats" className="h-display mb-4 text-2xl">
            Categorias
          </h2>
          <ul className="flex flex-col gap-2">
            {s.categories.map((c) => (
              <li key={c.id}>
                <Link to={`/categoria/${c.id}`} className="card flex items-center gap-3 p-4 hover:border-brand">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold">{c.category.name}</p>
                    <p className="text-xs text-muted">
                      {c._count.registrations} inscritos · {SC_STATUS[c.status]}
                    </p>
                  </div>
                  <span className="text-sm font-semibold text-brand">Grupos e chave</span>
                  <ChevronRight className="size-4 text-muted" />
                </Link>
              </li>
            ))}
          </ul>
          {s.description && <p className="mt-6 whitespace-pre-line text-sm text-muted">{s.description}</p>}
        </section>
        <section aria-labelledby="res">
          <h2 id="res" className="h-display mb-4 text-2xl">
            Resultados
          </h2>
          {results.loading ? (
            <Spinner />
          ) : !results.data?.length ? (
            <p className="text-sm text-muted">Os placares aparecem aqui assim que forem lançados.</p>
          ) : (
            <ul className="card divide-y divide-line/60">
              {results.data.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted">
                      {m.category}
                      {m.group ? ` · Grupo ${m.group}` : ''}
                    </p>
                    <p className={m.winnerSide === 'A' ? 'font-bold' : ''}>{sideLabel(m.sideA)}</p>
                    <p className={m.winnerSide === 'B' ? 'font-bold' : ''}>{sideLabel(m.sideB)}</p>
                  </div>
                  <span className="font-display font-bold tabular-nums">{setsText(m.result)}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
