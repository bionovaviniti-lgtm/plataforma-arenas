import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { dateBR, SC_STATUS, MATCH_STATUS, setsText, scoreUnit } from '../../lib/format.js';
import { Spinner, ErrorBox, Empty, Tabs, Badge } from '../../components/ui.jsx';
import Bracket from '../../components/Bracket.jsx';
import { StandingsTable } from '../admin/stage/Groups.jsx';
import { PortalHero } from './PortalLayout.jsx';

function Side({ side, won }) {
  if (!side?.length) return <p className="text-muted">A definir</p>;
  return (
    <p className={won ? 'font-bold' : ''}>
      {side.map((r, i) => (
        <span key={r.id}>
          {i > 0 && ' + '}
          {r.athletes.map((a, j) => (
            <span key={a.id}>
              {j > 0 && ' / '}
              <Link to={`/atletas/${a.id}`} className="hover:underline">
                {a.nickname || a.fullName}
              </Link>
            </span>
          ))}
        </span>
      ))}
    </p>
  );
}

export default function CategoryBoard() {
  const { id } = useParams();
  const board = useLoad(() => publicApi.get(`/public/stage-categories/${id}`).then((r) => r.data), [id]);
  const [tab, setTab] = useState(null);
  if (board.loading) return <Spinner />;
  if (board.error)
    return (
      <div className="mx-auto max-w-6xl p-4">
        <ErrorBox message={board.error} onRetry={board.reload} />
      </div>
    );
  const b = board.data;
  const sc = b.stageCategory;
  const unit = scoreUnit(sc.scoreFormat);
  const hasKO = b.matches.some((m) => m.phase === 'KNOCKOUT');
  const tabs = [
    b.finalStandings.length && { value: 'final', label: 'Classificação final' },
    b.groups.length && { value: 'groups', label: 'Grupos' },
    hasKO && { value: 'ko', label: 'Mata-mata' },
    { value: 'list', label: 'Inscritos', count: b.registrations.length },
  ].filter(Boolean);
  const current = tab || tabs[0].value;

  return (
    <>
      <PortalHero title={sc.category.name} subtitle={`${sc.stage.name} · ${dateBR(sc.stage.date)}`}>
        <div className="mt-4 flex items-center gap-3">
          <Link to={`/etapas/${sc.stage.id}`} className="flex items-center gap-1 text-sm text-white/70 hover:text-white">
            <ArrowLeft className="size-4" /> Voltar para a etapa
          </Link>
          <Badge tone="brand">{SC_STATUS[sc.status]}</Badge>
        </div>
      </PortalHero>
      <div className="mx-auto max-w-6xl px-4 py-6">
        <Tabs tabs={tabs} value={current} onChange={setTab} />

        {current === 'final' && (
          <ol className="card divide-y divide-line/60">
            {b.finalStandings.map((f) => (
              <li key={f.registration?.id} className="flex items-center gap-4 px-4 py-3">
                <span className={`w-10 font-display text-2xl font-extrabold ${f.placement === 1 ? 'text-brand-2' : f.placement <= 3 ? 'text-brand' : 'text-ink/40'}`}>{f.placement}º</span>
                <div className="min-w-0 flex-1">{f.registration && <Side side={[f.registration]} />}</div>
                <span className="font-display font-bold tabular-nums">{f.points} pts</span>
              </li>
            ))}
          </ol>
        )}

        {current === 'groups' && (
          <div className="grid gap-5 lg:grid-cols-2">
            {b.groups.map((g) => {
              const matches = b.matches.filter((m) => m.groupId === g.id && !m.isBye);
              return (
                <section key={g.id} className="card overflow-hidden">
                  <h2 className="bg-ink px-4 py-2.5 font-display text-base font-bold text-white">Grupo {g.name}</h2>
                  <StandingsTable group={g} unit={unit} compact />
                  <ul className="divide-y divide-line/60 border-t border-line">
                    {matches.map((m) => (
                      <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                        <div className="min-w-0 flex-1">
                          <Side side={m.sideA} won={m.winnerSide === 'A'} />
                          <Side side={m.sideB} won={m.winnerSide === 'B'} />
                        </div>
                        {m.result ? (
                          <span className="font-display font-bold tabular-nums">{setsText(m.result)}</span>
                        ) : (
                          <Badge tone={m.status === 'IN_PROGRESS' ? 'yellow' : 'gray'}>{MATCH_STATUS[m.status]}</Badge>
                        )}
                      </li>
                    ))}
                  </ul>
                </section>
              );
            })}
          </div>
        )}

        {current === 'ko' && (
          <div className="card p-4">
            <Bracket matches={b.matches} />
          </div>
        )}

        {current === 'list' &&
          (b.registrations.length === 0 ? (
            <Empty title="Inscrições ainda não publicadas" />
          ) : (
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {b.registrations.map((r) => (
                <li key={r.id} className="card px-4 py-3 text-sm">
                  <Side side={[r]} />
                </li>
              ))}
            </ul>
          ))}
      </div>
    </>
  );
}
