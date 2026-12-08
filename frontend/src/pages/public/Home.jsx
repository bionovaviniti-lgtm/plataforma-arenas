import { Link } from 'react-router-dom';
import { CalendarPlus, UtensilsCrossed, ChevronRight, Handshake } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useArena, useLoad } from '../../lib/context.jsx';
import { dateBR, setsText, SPORTS } from '../../lib/format.js';
import { Spinner, ErrorBox, Avatar } from '../../components/ui.jsx';

const sideLabel = (side) => side.map((r) => r?.label).join(' + ');

export default function Home() {
  const { arena } = useArena();
  const hasT = Boolean(arena.modules?.tournaments);
  const home = useLoad(() => (hasT ? publicApi.get('/public/home').then((r) => r.data) : Promise.resolve(null)), [hasT]);

  return (
    <>
      <section className="court-lines relative overflow-hidden bg-ink text-white">
        <div className="mx-auto max-w-6xl px-4 pt-10 pb-14 sm:pt-16 sm:pb-20">
          <p className="text-sm text-white/60">{arena.sports.map((s) => SPORTS[s]).join(' · ')}</p>
          <h1 className="h-display mt-3 max-w-3xl text-4xl leading-[1.05] sm:text-6xl">{home.data?.circuit?.name || arena.name}</h1>
          {home.data?.circuit && <p className="mt-3 text-white/70">Ranking, etapas e resultados atualizados a cada jogo.</p>}
          <div className="mt-8 flex flex-wrap gap-3">
            {Boolean(arena.modules?.bookings) && (
              <Link to="/reservar" className="btn-brand min-h-12 px-6 text-base">
                <CalendarPlus className="size-5" /> Reservar quadra
              </Link>
            )}
            {hasT && (
              <Link to="/ranking" className="btn min-h-12 border border-white/25 px-6 text-base text-white hover:bg-white/10">
                Ver ranking
              </Link>
            )}
            {Boolean(arena.modules?.menu) && (
              <Link to="/cardapio" className="btn min-h-12 border border-white/25 px-6 text-base text-white hover:bg-white/10">
                <UtensilsCrossed className="size-5" /> Cardápio
              </Link>
            )}
          </div>
        </div>
        <div className="h-3 bg-brand-2" aria-hidden="true" />
      </section>

      {(arena.modules?.bookings || hasT) && (
        <div className="mx-auto max-w-6xl px-4">
          <Link to="/parceiros" className="card mt-6 flex items-center gap-4 p-4 hover:border-brand">
            <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand text-white">
              <Handshake className="size-4" aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">Procurando dupla ou alguém pra fechar o jogo?</span>
              <span className="block text-sm text-muted">Veja quem está procurando parceiro ou publique o seu horário.</span>
            </span>
            <ChevronRight className="size-4 text-muted" aria-hidden="true" />
          </Link>
        </div>
      )}

      {hasT && (
        <div className="mx-auto max-w-6xl px-4">
          {home.loading ? (
            <Spinner />
          ) : home.error ? (
            <div className="py-8">
              <ErrorBox message={home.error} onRetry={home.reload} />
            </div>
          ) : (
            <>
              {home.data.highlights.length > 0 && (
                <section className="mt-10" aria-labelledby="lideres">
                  <div className="mb-4 flex items-end justify-between">
                    <h2 id="lideres" className="h-display text-2xl">
                      Líderes do ranking
                    </h2>
                    <Link to="/ranking" className="text-sm font-semibold text-brand hover:underline">
                      Ranking completo
                    </Link>
                  </div>
                  <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                    {home.data.highlights.map((h) => (
                      <article key={h.category.id} className="card overflow-hidden">
                        <h3 className="bg-brand px-4 py-2.5 font-display text-sm font-bold text-white">{h.category.name}</h3>
                        <ol>
                          {h.top.map((r) => (
                            <li key={r.id} className="border-b border-line/60 last:border-0">
                              <Link to={`/atletas/${r.athlete.id}`} className="flex items-center gap-3 px-4 py-2.5 hover:bg-sand">
                                <span className={`w-6 font-display text-lg font-extrabold ${r.position === 1 ? 'text-brand-2' : 'text-ink/40'}`}>{r.position}</span>
                                <Avatar name={r.athlete.fullName} src={r.athlete.photoUrl} size={32} />
                                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.athlete.nickname || r.athlete.fullName}</span>
                                <span className="font-display text-sm font-bold tabular-nums">{r.totalPoints}</span>
                              </Link>
                            </li>
                          ))}
                        </ol>
                      </article>
                    ))}
                  </div>
                </section>
              )}

              <div className="mt-10 grid gap-8 lg:grid-cols-[1fr_1.4fr]">
                <section aria-labelledby="etapas">
                  <h2 id="etapas" className="h-display mb-4 text-2xl">
                    Etapas
                  </h2>
                  {[...home.data.upcomingStages, ...home.data.recentStages].length === 0 ? (
                    <p className="text-sm text-muted">O calendário de etapas sai em breve.</p>
                  ) : (
                    <ul className="flex flex-col gap-2">
                      {[...home.data.upcomingStages.map((s) => ({ ...s, upcoming: true })), ...home.data.recentStages].map((s) => (
                        <li key={s.id}>
                          <Link to={`/etapas/${s.id}`} className="card flex items-center gap-4 p-4 hover:border-brand">
                            <div className="w-14 shrink-0 text-center">
                              <p className="font-display text-2xl font-extrabold leading-none">{dateBR(s.date).slice(0, 2)}</p>
                              <p className="text-xs text-muted">{dateBR(s.date).slice(3, 5)}/{dateBR(s.date).slice(8)}</p>
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="truncate font-semibold">{s.name}</p>
                              <p className="text-xs text-muted">{s.upcoming ? 'Próxima' : s.status === 'IN_PROGRESS' ? 'Em andamento' : 'Encerrada'}</p>
                            </div>
                            <ChevronRight className="size-4 text-muted" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
                <section aria-labelledby="resultados">
                  <h2 id="resultados" className="h-display mb-4 text-2xl">
                    Últimos resultados
                  </h2>
                  {home.data.recentResults.length === 0 ? (
                    <p className="text-sm text-muted">Os placares aparecem aqui assim que forem lançados.</p>
                  ) : (
                    <ul className="card divide-y divide-line/60">
                      {home.data.recentResults.map((m) => (
                        <li key={m.id}>
                          <Link to={`/categoria/${m.stageCategoryId}`} className="flex items-center gap-3 px-4 py-3 text-sm hover:bg-sand">
                            <div className="min-w-0 flex-1">
                              <p className="text-xs text-muted">
                                {m.category} · {m.stage.name}
                              </p>
                              <p className={m.winnerSide === 'A' ? 'font-bold' : ''}>{sideLabel(m.sideA)}</p>
                              <p className={m.winnerSide === 'B' ? 'font-bold' : ''}>{sideLabel(m.sideB)}</p>
                            </div>
                            <span className="font-display font-bold tabular-nums">{setsText(m.result)}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
