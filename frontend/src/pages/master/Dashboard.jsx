import { Link } from 'react-router-dom';
import { Building2, BadgeDollarSign, AlertTriangle, PauseCircle } from 'lucide-react';
import { platformApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { money, dateTimeBR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Stat } from '../../components/ui.jsx';

export default function MasterDashboard() {
  const d = useLoad(() => platformApi.get('/platform/dashboard').then((r) => r.data), []);
  if (d.loading) return <Spinner />;
  if (d.error) return <ErrorBox message={d.error} onRetry={d.reload} />;
  const s = d.data;
  return (
    <>
      <PageHeader title="Visão geral" subtitle="Arenas atendidas e mensalidades." actions={<Link to="/master/arenas" className="btn-primary">Ver arenas</Link>} />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Arenas cadastradas" value={s.total} icon={Building2} />
        <Stat label="Receita mensal (ativas)" value={money(s.monthlyRevenueCents)} icon={BadgeDollarSign} tone="bg-green-100 text-green-800" />
        <Stat label="Mensalidades vencidas" value={s.overdue} icon={AlertTriangle} tone={s.overdue ? 'bg-red-100 text-red-800' : undefined} />
        <Stat label="Suspensas" value={s.byStatus.SUSPENDED || 0} icon={PauseCircle} />
      </div>
      <h2 className="h-display mt-10 mb-3 text-lg">Atividade recente</h2>
      <ul className="card divide-y divide-line/60">
        {s.recentActivity.length === 0 && <li className="p-4 text-sm text-muted">Nada por aqui ainda.</li>}
        {s.recentActivity.map((a) => (
          <li key={a.id} className="flex flex-wrap gap-x-4 px-4 py-2.5 text-sm">
            <span className="w-36 shrink-0 text-xs text-muted">{dateTimeBR(a.createdAt)}</span>
            <span className="flex-1">{a.summary}</span>
            <span className="text-xs text-muted">{a.user?.name}</span>
          </li>
        ))}
      </ul>
    </>
  );
}
