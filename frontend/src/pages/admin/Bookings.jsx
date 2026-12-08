import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { addDaysISO, dateBR, money, todayISO, BOOKING_STATUS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Badge, Select, Tabs } from '../../components/ui.jsx';
import { BookingModal } from './bookingModals.jsx';

const TONE = { PENDING: 'yellow', CONFIRMED: 'green', CANCELLED: 'gray', COMPLETED: 'blue', NO_SHOW: 'red' };

export default function Bookings() {
  const [range, setRange] = useState({ from: todayISO(), to: addDaysISO(todayISO(), 14) });
  const [status, setStatus] = useState('PENDING');
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setSearch(text), 300);
    return () => clearTimeout(t);
  }, [text]);
  const list = useLoad(() => {
    const p = new URLSearchParams({ from: range.from, to: range.to });
    if (status) p.set('status', status);
    if (search) p.set('search', search);
    return api.get(`/admin/bookings?${p}`).then((r) => r.data);
  }, [range, status, search]);
  const [selected, setSelected] = useState(null);

  return (
    <>
      <PageHeader title="Reservas" subtitle="Pedidos de reserva feitos pelo portal chegam como aguardando confirmação." />
      <Tabs
        value={status}
        onChange={setStatus}
        tabs={[
          { value: 'PENDING', label: 'Aguardando' },
          { value: 'CONFIRMED', label: 'Confirmadas' },
          { value: '', label: 'Todas' },
          { value: 'CANCELLED', label: 'Canceladas' },
        ]}
      />
      <div className="mb-4 flex flex-wrap items-end gap-2">
        <div className="relative min-w-56 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input className="input pl-9" placeholder="Nome, telefone ou código" value={text} onChange={(e) => setText(e.target.value)} aria-label="Buscar reserva" />
        </div>
        <input type="date" className="input w-40" value={range.from} onChange={(e) => setRange({ ...range, from: e.target.value })} aria-label="De" />
        <input type="date" className="input w-40" value={range.to} onChange={(e) => setRange({ ...range, to: e.target.value })} aria-label="Até" />
        <Select value="" onChange={(e) => e.target.value && setRange({ from: todayISO(), to: addDaysISO(todayISO(), Number(e.target.value)) })} aria-label="Período rápido">
          <option value="">Período…</option>
          <option value="0">Hoje</option>
          <option value="7">Próximos 7 dias</option>
          <option value="30">Próximos 30 dias</option>
        </Select>
      </div>
      {list.loading ? (
        <Spinner />
      ) : list.error ? (
        <ErrorBox message={list.error} onRetry={list.reload} />
      ) : list.data.length === 0 ? (
        <Empty title="Nenhuma reserva neste filtro" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Quando</th>
                <th>Quadra</th>
                <th>Cliente</th>
                <th>Valor</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((b) => (
                <tr key={b.id} className="cursor-pointer hover:bg-sand/60" onClick={() => setSelected(b)}>
                  <td className="whitespace-nowrap">
                    <span className="font-semibold">{dateBR(b.date)}</span> <span className="text-muted">{b.start}–{b.end}</span>
                  </td>
                  <td>{b.court.name}</td>
                  <td>
                    <button type="button" className="font-semibold hover:underline" onClick={() => setSelected(b)}>
                      {b.customerName}
                    </button>
                    {b.seriesId && <span className="ml-1 text-xs text-muted">· fixo</span>}
                  </td>
                  <td className="tabular-nums">
                    {money(b.priceCents)} {b.paid && <Badge tone="green">Pago</Badge>}
                  </td>
                  <td>
                    <Badge tone={TONE[b.status]}>{BOOKING_STATUS[b.status]}</Badge>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selected && <BookingModal booking={selected} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); list.reload(); }} />}
    </>
  );
}
