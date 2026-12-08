import { useEffect, useRef, useState } from 'react';
import { Plus, Bell, BellOff } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { money, todayISO, ORDER_STATUS, PAYMENT_METHODS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Badge, Modal, Field, Input, Select, AsyncButton, Tabs } from '../../components/ui.jsx';

const COLUMNS = [
  { status: 'RECEIVED', title: 'Novos', next: 'PREPARING', action: 'Começar preparo' },
  { status: 'PREPARING', title: 'Em preparo', next: 'READY', action: 'Pronto' },
  { status: 'READY', title: 'Prontos', next: 'DELIVERED', action: 'Entregue' },
];
const minutesAgo = (d) => Math.max(0, Math.round((Date.now() - new Date(d).getTime()) / 60000));

export default function Orders() {
  const toast = useToast();
  const { can } = useAuth();
  const canAct = can('ADMIN', 'ORGANIZER', 'ATTENDANT');
  const [view, setView] = useState('board');
  const [date, setDate] = useState(todayISO());
  const [sound, setSound] = useState(false);
  const known = useRef(null);
  const orders = useLoad(() => api.get(`/admin/menu/orders?date=${date}`).then((r) => r.data), [date]);
  const [paying, setPaying] = useState(null);
  const [creating, setCreating] = useState(false);

  // atualiza a cada 10 s e avisa com som quando chega pedido novo
  useEffect(() => {
    const t = setInterval(() => document.visibilityState === 'visible' && orders.reload({ silent: true }), 10000);
    return () => clearInterval(t);
  }, [orders]);
  useEffect(() => {
    const ids = new Set((orders.data?.orders || []).filter((o) => o.status === 'RECEIVED').map((o) => o.id));
    if (known.current && sound && [...ids].some((id) => !known.current.has(id))) beep();
    known.current = ids;
  }, [orders.data, sound]);

  const move = async (o, status) => {
    try {
      await api.put(`/admin/menu/orders/${o.id}/status`, { status });
      orders.reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  if (orders.loading && !orders.data) return <Spinner />;
  if (orders.error) return <ErrorBox message={orders.error} onRetry={orders.reload} />;
  const list = orders.data.orders;

  return (
    <>
      <PageHeader
        title="Pedidos"
        subtitle={`${orders.data.totals.count} pedido(s) · vendido ${money(orders.data.totals.totalCents)} · recebido ${money(orders.data.totals.paidCents)}`}
        actions={
          <>
            <button type="button" className="btn-ghost" onClick={() => setSound(!sound)} aria-pressed={sound}>
              {sound ? <Bell className="size-4" /> : <BellOff className="size-4" />} {sound ? 'Som ligado' : 'Avisar com som'}
            </button>
            {canAct && (
              <button type="button" className="btn-primary" onClick={() => setCreating(true)}>
                <Plus className="size-4" /> Pedido no balcão
              </button>
            )}
          </>
        }
      />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Tabs
          value={view}
          onChange={setView}
          tabs={[
            { value: 'board', label: 'Em andamento' },
            { value: 'all', label: 'Todos do dia', count: list.length },
          ]}
        />
        <input type="date" className="input mb-5 w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Dia" />
      </div>

      {view === 'board' ? (
        <div className="grid gap-4 lg:grid-cols-3">
          {COLUMNS.map((col) => {
            const items = list.filter((o) => o.status === col.status);
            return (
              <section key={col.status} className="rounded-2xl bg-sand-2/60 p-3" aria-label={col.title}>
                <h2 className="mb-3 flex items-center justify-between px-1 font-display text-sm font-bold">
                  {col.title} <span className="rounded-full bg-white px-2 text-xs">{items.length}</span>
                </h2>
                <ul className="flex flex-col gap-3">
                  {items.map((o) => (
                    <li key={o.id} className="card p-4">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-display text-lg font-bold">#{o.number}</p>
                          <p className="text-sm font-semibold">{o.location}</p>
                          <p className="text-xs text-muted">
                            {o.customerName} · há {minutesAgo(o.createdAt)} min
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-semibold tabular-nums">{money(o.totalCents)}</p>
                          {o.paid ? <Badge tone="green">Pago</Badge> : <Badge tone="yellow">A pagar</Badge>}
                        </div>
                      </div>
                      <ul className="my-3 border-y border-dashed border-line py-2 text-sm">
                        {o.items.map((i) => (
                          <li key={i.id}>
                            <span className="font-bold">{i.quantity}×</span> {i.name}
                            {i.notes && <span className="block pl-5 text-xs text-brand-2">{i.notes}</span>}
                          </li>
                        ))}
                      </ul>
                      {o.notes && <p className="mb-2 rounded-lg bg-sand p-2 text-xs">{o.notes}</p>}
                      {canAct && (
                        <div className="flex flex-wrap gap-2">
                          <AsyncButton className="btn-brand btn-sm flex-1" onClick={() => move(o, col.next)}>
                            {col.action}
                          </AsyncButton>
                          {!o.paid && (
                            <button type="button" className="btn-ghost btn-sm" onClick={() => setPaying(o)}>
                              Receber
                            </button>
                          )}
                          <AsyncButton className="btn-ghost btn-sm text-red-700" confirm={`Cancelar o pedido #${o.number}?`} onClick={() => move(o, 'CANCELLED')}>
                            Cancelar
                          </AsyncButton>
                        </div>
                      )}
                    </li>
                  ))}
                  {items.length === 0 && <li className="px-1 py-6 text-center text-sm text-muted">Nenhum pedido</li>}
                </ul>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>#</th>
                <th>Hora</th>
                <th>Local</th>
                <th>Cliente</th>
                <th>Itens</th>
                <th>Total</th>
                <th>Situação</th>
                <th>Pagamento</th>
              </tr>
            </thead>
            <tbody>
              {list.map((o) => (
                <tr key={o.id}>
                  <td className="font-display font-bold">{o.number}</td>
                  <td className="tabular-nums">{new Date(o.createdAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</td>
                  <td>{o.location}</td>
                  <td>{o.customerName}</td>
                  <td className="text-xs text-muted">{o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}</td>
                  <td className="tabular-nums">{money(o.totalCents)}</td>
                  <td>
                    <Badge tone={o.status === 'CANCELLED' ? 'gray' : o.status === 'DELIVERED' ? 'blue' : 'yellow'}>{ORDER_STATUS[o.status]}</Badge>
                  </td>
                  <td>
                    {o.paid ? (
                      <Badge tone="green">{PAYMENT_METHODS[o.paymentMethod] || 'Pago'}</Badge>
                    ) : canAct && o.status !== 'CANCELLED' ? (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setPaying(o)}>
                        Receber
                      </button>
                    ) : (
                      '—'
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {paying && <PayModal order={paying} onClose={() => setPaying(null)} onDone={() => { setPaying(null); orders.reload(); }} />}
      {creating && <CounterOrderModal onClose={() => setCreating(false)} onDone={() => { setCreating(false); orders.reload(); }} />}
    </>
  );
}

function beep() {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    o.frequency.value = 880;
    o.connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + 0.25);
  } catch {
    /* navegador sem áudio */
  }
}

function PayModal({ order, onClose, onDone }) {
  const toast = useToast();
  const [method, setMethod] = useState('PIX');
  return (
    <Modal
      open
      onClose={onClose}
      title={`Receber pedido #${order.number}`}
      size="sm"
      footer={
        <AsyncButton
          onClick={async () => {
            try {
              await api.put(`/admin/menu/orders/${order.id}/payment`, { paid: true, paymentMethod: method });
              toast.success('Pagamento registrado');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Confirmar {money(order.totalCents)}
        </AsyncButton>
      }
    >
      <Field label="Forma de pagamento">
        <Select value={method} onChange={(e) => setMethod(e.target.value)}>
          {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
    </Modal>
  );
}

function CounterOrderModal({ onClose, onDone }) {
  const toast = useToast();
  const menu = useLoad(() => api.get('/admin/menu/categories').then((r) => r.data), []);
  const [form, setForm] = useState({ customerName: 'Balcão', location: 'Balcão', qty: {}, paymentMethod: '' });
  const items = (menu.data || []).flatMap((c) => c.items.filter((i) => i.available));
  const total = items.reduce((s, i) => s + (form.qty[i.id] || 0) * i.priceCents, 0);
  return (
    <Modal
      open
      onClose={onClose}
      title="Pedido no balcão"
      footer={
        <AsyncButton
          disabled={!total}
          onClick={async () => {
            try {
              await api.post('/admin/menu/orders', {
                customerName: form.customerName, location: form.location,
                ...(form.paymentMethod ? { paid: true, paymentMethod: form.paymentMethod } : {}),
                items: Object.entries(form.qty).filter(([, q]) => q > 0).map(([id, q]) => ({ menuItemId: Number(id), quantity: q })),
              });
              toast.success('Pedido lançado');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Lançar {money(total)}
        </AsyncButton>
      }
    >
      <div className="mb-4 grid grid-cols-2 gap-3">
        <Field label="Cliente">
          <Input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
        </Field>
        <Field label="Mesa ou quadra">
          <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
        </Field>
        <Field label="Pagamento" className="col-span-2">
          <Select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
            <option value="">A receber depois</option>
            {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
              <option key={k} value={k}>
                Já recebido · {v}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      {menu.loading ? (
        <Spinner />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((i) => (
            <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
              <span className="flex-1">{i.name}</span>
              <span className="tabular-nums text-muted">{money(i.priceCents)}</span>
              <input
                className="input min-h-9 w-16 text-center"
                type="number"
                min="0"
                value={form.qty[i.id] || ''}
                placeholder="0"
                onChange={(e) => setForm({ ...form, qty: { ...form.qty, [i.id]: Math.max(0, Number(e.target.value) || 0) } })}
                aria-label={`Quantidade de ${i.name}`}
              />
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}
