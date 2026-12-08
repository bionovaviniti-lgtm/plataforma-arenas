import { Link } from 'react-router-dom';
import { Users, Layers, Trophy, Clock, CheckCircle2, AlertCircle, CalendarDays, ShoppingBag } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad } from '../../lib/context.jsx';
import { dateBR, dateTimeBR, money, todayISO, STAGE_STATUS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Stat, Badge } from '../../components/ui.jsx';

export default function Dashboard() {
  const { user, arena, hasModule, can } = useAuth();
  const { data, loading, error, reload } = useLoad(async () => {
    const [dash, agenda, orders] = await Promise.all([
      api.get('/admin/dashboard').then((r) => r.data),
      hasModule('bookings') && can('ADMIN', 'ORGANIZER', 'ATTENDANT') ? api.get(`/admin/bookings?from=${todayISO()}&to=${todayISO()}`).then((r) => r.data) : null,
      hasModule('menu') && can('ADMIN', 'ORGANIZER', 'ATTENDANT', 'RESULTS_OPERATOR') ? api.get('/admin/menu/orders').then((r) => r.data) : null,
    ]);
    return { dash, agenda, orders };
  }, []);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const { dash, agenda, orders } = data;
  const activeBookings = agenda?.filter((b) => ['PENDING', 'CONFIRMED'].includes(b.status)) || [];
  const pending = agenda?.filter((b) => b.status === 'PENDING').length || 0;
  const openOrders = orders?.orders.filter((o) => ['RECEIVED', 'PREPARING', 'READY'].includes(o.status)).length || 0;

  return (
    <>
      <PageHeader title={`Olá, ${user.name.split(' ')[0]}`} subtitle={`Resumo de hoje em ${arena.name}`} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {hasModule('tournaments') && (
          <>
            <Stat label="Atletas ativos" value={dash.athletes} icon={Users} />
            <Stat label="Circuitos ativos" value={`${dash.activeCircuits} de ${dash.circuits}`} icon={Layers} />
            <Stat label="Etapas finalizadas" value={dash.finishedStages} icon={Trophy} />
            <Stat label="Resultados a lançar" value={dash.awaitingResults} icon={AlertCircle} tone={dash.awaitingResults ? 'bg-amber-100 text-amber-800' : undefined} />
            <Stat label="Partidas pendentes" value={dash.pendingMatches} icon={Clock} />
            <Stat label="Partidas finalizadas" value={dash.finishedMatches} icon={CheckCircle2} />
          </>
        )}
        {agenda && <Stat label={pending ? `Reservas hoje · ${pending} aguardando` : 'Reservas hoje'} value={activeBookings.length} icon={CalendarDays} tone={pending ? 'bg-amber-100 text-amber-800' : undefined} />}
        {orders && <Stat label={`Pedidos abertos · ${money(orders.totals.totalCents)} hoje`} value={openOrders} icon={ShoppingBag} />}
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        {hasModule('tournaments') && (
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Próximas etapas</h2>
              <Link to="/painel/etapas" className="text-sm font-semibold text-brand hover:underline">
                Ver etapas
              </Link>
            </div>
            {dash.upcomingStages.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma etapa agendada.</p>
            ) : (
              <ul className="divide-y divide-line">
                {dash.upcomingStages.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                    <Link to={`/painel/etapas/${s.id}`} className="min-w-0">
                      <p className="truncate text-sm font-semibold">{s.name}</p>
                      <p className="text-xs text-muted">
                        {dateBR(s.date)} · {s.circuit.name}
                      </p>
                    </Link>
                    <Badge tone="blue">{STAGE_STATUS[s.status]}</Badge>
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        {agenda && (
          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Quadras hoje</h2>
              <Link to="/painel/agenda" className="text-sm font-semibold text-brand hover:underline">
                Abrir agenda
              </Link>
            </div>
            {activeBookings.length === 0 ? (
              <p className="text-sm text-muted">Nenhuma reserva para hoje.</p>
            ) : (
              <ul className="divide-y divide-line">
                {activeBookings.slice(0, 8).map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="font-semibold tabular-nums">
                      {b.start}–{b.end}
                    </span>
                    <span className="min-w-0 flex-1 truncate">{b.customerName}</span>
                    <span className="text-xs text-muted">{b.court.name}</span>
                    {b.status === 'PENDING' && <Badge tone="yellow">Confirmar</Badge>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        )}
        <section className="card p-5 lg:col-span-2">
          <h2 className="mb-3 font-display text-base font-bold">Últimas ações</h2>
          {dash.recentActivity.length === 0 ? (
            <p className="text-sm text-muted">Nada registrado ainda.</p>
          ) : (
            <ul className="divide-y divide-line">
              {dash.recentActivity.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span>{a.summary || a.action}</span>
                  <span className="text-xs text-muted">
                    {a.user?.name || 'Sistema'} · {dateTimeBR(a.createdAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </>
  );
}
