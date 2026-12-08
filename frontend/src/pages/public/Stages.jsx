import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { dateBR, STAGE_STATUS } from '../../lib/format.js';
import { Spinner, ErrorBox, Empty, Badge } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

export const STAGE_TONE = { OPEN: 'blue', CLOSED: 'gray', IN_PROGRESS: 'yellow', FINISHED: 'green' };

export default function Stages() {
  const circuits = useLoad(() => publicApi.get('/public/circuits').then((r) => r.data), []);
  const [circuitId, setCircuitId] = useState(null);
  useEffect(() => {
    if (circuits.data?.length && !circuitId) setCircuitId((circuits.data.find((c) => c.status === 'ACTIVE') || circuits.data[0]).id);
  }, [circuits.data, circuitId]);
  const stages = useLoad(() => (circuitId ? publicApi.get(`/public/circuits/${circuitId}/stages`).then((r) => r.data) : Promise.resolve([])), [circuitId]);

  return (
    <>
      <PortalHero title="Etapas" subtitle="Calendário do circuito, grupos, chaves e resultados de cada etapa.">
        {circuits.data?.length > 1 && (
          <div className="mt-6 flex flex-wrap gap-2">
            {circuits.data.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => setCircuitId(c.id)}
                aria-pressed={c.id === circuitId}
                className={`rounded-full px-4 py-2 text-sm font-semibold ${c.id === circuitId ? 'bg-brand-2 text-ink' : 'bg-white/10 text-white/80'}`}
              >
                {c.name}
              </button>
            ))}
          </div>
        )}
      </PortalHero>
      <div className="mx-auto max-w-6xl px-4 py-8">
        {circuits.loading || stages.loading ? (
          <Spinner />
        ) : circuits.error || stages.error ? (
          <ErrorBox message={circuits.error || stages.error} onRetry={stages.reload} />
        ) : !stages.data.length ? (
          <Empty title="Nenhuma etapa publicada ainda" />
        ) : (
          <ol className="relative flex flex-col gap-4 border-l-2 border-line pl-6">
            {stages.data.map((s) => (
              <li key={s.id} className="relative">
                <span className={`absolute top-6 -left-[33px] size-4 rounded-full border-4 border-sand ${s.status === 'FINISHED' ? 'bg-brand' : 'bg-brand-2'}`} aria-hidden="true" />
                <Link to={`/etapas/${s.id}`} className="card block p-5 hover:border-brand">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-brand">{dateBR(s.date)}</span>
                    <Badge tone={STAGE_TONE[s.status]}>{STAGE_STATUS[s.status]}</Badge>
                  </div>
                  <h2 className="h-display mt-1 text-xl">{s.name}</h2>
                  {s.location && (
                    <p className="mt-1 flex items-center gap-1 text-sm text-muted">
                      <MapPin className="size-3.5" /> {s.location}
                    </p>
                  )}
                  <p className="mt-3 text-sm text-muted">
                    {s.categories.map((c) => `${c.category.name} (${c._count.registrations})`).join(' · ')}
                  </p>
                </Link>
              </li>
            ))}
          </ol>
        )}
      </div>
    </>
  );
}
