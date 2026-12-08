import { useState } from 'react';
import { Plus, Download, Lock, Unlock, ArrowDownLeft, ArrowUpRight, Wallet, Clock, MessageCircle, Trash2 } from 'lucide-react';
import { api, download } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import {
  money, centsFromInput, dateBR, dateTimeBR, todayISO, addDaysISO, PAYMENT_METHODS, CASH_IN, CASH_OUT, CASH_LABEL, whatsappUrl,
} from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, AsyncButton, Badge } from '../../components/ui.jsx';

function presets() {
  const t = todayISO();
  const monthStart = `${t.slice(0, 8)}01`;
  const lastMonthEnd = addDaysISO(monthStart, -1);
  return [
    { key: 'hoje', label: 'Hoje', from: t, to: t },
    { key: 'ontem', label: 'Ontem', from: addDaysISO(t, -1), to: addDaysISO(t, -1) },
    { key: '7', label: 'Últimos 7 dias', from: addDaysISO(t, -6), to: t },
    { key: 'mes', label: 'Este mês', from: monthStart, to: t },
    { key: 'passado', label: 'Mês passado', from: `${lastMonthEnd.slice(0, 8)}01`, to: lastMonthEnd },
  ];
}
const time = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export default function Finance() {
  const { can } = useAuth();
  const toast = useToast();
  const isAdmin = can('ADMIN');
  const [range, setRange] = useState(() => presets()[0]);
  const data = useLoad(() => api.get(`/admin/finance/summary?from=${range.from}&to=${range.to}`).then((r) => r.data), [range.from, range.to]);
  const [entry, setEntry] = useState(null);
  const [closing, setClosing] = useState(false);
  const [receiving, setReceiving] = useState(null);
  const single = range.from === range.to;
  const s = data.data;

  return (
    <>
      <PageHeader
        title="Caixa e relatórios"
        subtitle="Reservas, bar e lançamentos num só lugar. Tudo entra pelo dia em que o dinheiro foi recebido."
        actions={
          <>
            <AsyncButton
              className="btn-ghost"
              onClick={() => download(`/admin/finance/export?from=${range.from}&to=${range.to}`, `caixa-${range.from}${single ? '' : `-a-${range.to}`}.xlsx`).catch(toast.fromError)}
            >
              <Download className="size-4" /> Exportar Excel
            </AsyncButton>
            <button type="button" className="btn-primary" onClick={() => setEntry({ kind: 'IN', category: 'MENSALIDADE', description: '', amount: '', paymentMethod: 'PIX', date: todayISO() })}>
              <Plus className="size-4" /> Novo lançamento
            </button>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        {presets().map((p) => (
          <button
            key={p.key}
            type="button"
            aria-pressed={range.from === p.from && range.to === p.to}
            onClick={() => setRange(p)}
            className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${range.from === p.from && range.to === p.to ? 'bg-ink text-white' : 'bg-white text-ink ring-1 ring-line hover:ring-ink'}`}
          >
            {p.label}
          </button>
        ))}
        <span className="ml-1 flex items-center gap-1.5 text-sm text-muted">
          <input type="date" className="input min-h-9 w-40" value={range.from} max={todayISO()} aria-label="De" onChange={(e) => e.target.value && setRange({ from: e.target.value, to: e.target.value > range.to ? e.target.value : range.to })} />
          até
          <input type="date" className="input min-h-9 w-40" value={range.to} min={range.from} aria-label="Até" onChange={(e) => e.target.value && setRange({ ...range, to: e.target.value })} />
        </span>
      </div>

      {data.loading && !s ? (
        <Spinner />
      ) : data.error ? (
        <ErrorBox message={data.error} onRetry={data.reload} />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Total label="Entradas" value={s.totals.inCents} icon={ArrowDownLeft} tone="bg-green-100 text-green-800" />
            <Total label="Saídas" value={-s.totals.outCents} icon={ArrowUpRight} tone="bg-red-100 text-red-800" />
            <Total label={single ? 'Saldo do dia' : 'Saldo do período'} value={s.totals.netCents} icon={Wallet} strong />
            <Total label="A receber" value={s.totals.receivableCents} icon={Clock} tone="bg-amber-100 text-amber-900" hint={`${s.receivables.length} em aberto`} />
          </div>

          {single && (
            <ClosingCard
              date={range.from}
              summary={s}
              isAdmin={isAdmin}
              onClose={() => setClosing(true)}
              onReopen={async (c) => {
                try {
                  await api.delete(`/admin/finance/closings/${c.id}`);
                  toast.success('Caixa reaberto');
                  data.reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            />
          )}

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <section className="card p-5" aria-labelledby="formas">
              <h2 id="formas" className="mb-4 font-display text-base font-bold">Por forma de pagamento</h2>
              <Bars
                rows={s.byMethod.filter((m) => m.inCents || m.outCents).map((m) => ({ label: PAYMENT_METHODS[m.method], value: m.inCents, sub: m.outCents ? `saídas ${money(m.outCents)}` : null }))}
                empty="Nenhum recebimento no período."
              />
            </section>
            <section className="card p-5" aria-labelledby="origem">
              <h2 id="origem" className="mb-4 font-display text-base font-bold">Por origem</h2>
              <Bars
                rows={[
                  { label: 'Reservas de quadra', value: s.byOrigin.bookings },
                  { label: 'Bar e cardápio', value: s.byOrigin.bar },
                  ...Object.entries(s.byOrigin.entries).map(([k, v]) => ({ label: CASH_LABEL[k] || k, value: v })),
                  ...Object.entries(s.byOrigin.expenses).map(([k, v]) => ({ label: CASH_LABEL[k] || k, value: -v })),
                ].filter((r) => r.value)}
                empty="Nenhum movimento no período."
              />
            </section>
          </div>

          {!single && <Daily days={s.daily} />}

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.6fr_1fr]">
            <section aria-labelledby="mov">
              <h2 id="mov" className="mb-3 font-display text-lg font-bold">
                Movimentos <span className="font-sans text-sm font-normal text-muted">({s.movements.length})</span>
              </h2>
              {s.movements.length === 0 ? (
                <Empty title="Nada recebido nem pago neste período">Reservas e pedidos marcados como pagos aparecem aqui sozinhos.</Empty>
              ) : (
                <div className="card overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>{single ? 'Hora' : 'Quando'}</th>
                        <th>Descrição</th>
                        <th>Forma</th>
                        <th className="text-right">Valor</th>
                        {isAdmin && <th className="w-10" />}
                      </tr>
                    </thead>
                    <tbody>
                      {s.movements.map((m) => (
                        <tr key={`${m.type}-${m.id}`}>
                          <td className="whitespace-nowrap text-xs text-muted tabular-nums">{single ? time(m.at) : dateTimeBR(m.at)}</td>
                          <td>
                            <p className="text-sm">{m.description}</p>
                            <p className="text-xs text-muted">
                              {CASH_LABEL[m.category] || m.category}
                              {m.user ? ` · por ${m.user}` : ''}
                            </p>
                          </td>
                          <td className="whitespace-nowrap text-sm">{PAYMENT_METHODS[m.method] || m.method}</td>
                          <td className={`whitespace-nowrap text-right font-semibold tabular-nums ${m.kind === 'OUT' ? 'text-red-700' : 'text-green-800'}`}>
                            {m.kind === 'OUT' ? '− ' : '+ '}
                            {money(m.amountCents)}
                          </td>
                          {isAdmin && (
                            <td>
                              {m.type === 'ENTRY' && (
                                <AsyncButton
                                  className="rounded-lg p-1.5 text-muted hover:bg-red-50 hover:text-red-700"
                                  confirm={`Excluir o lançamento "${m.description}"?`}
                                  aria-label={`Excluir ${m.description}`}
                                  onClick={async () => {
                                    try {
                                      await api.delete(`/admin/finance/entries/${m.id}`);
                                      data.reload();
                                    } catch (err) {
                                      toast.fromError(err);
                                    }
                                  }}
                                >
                                  <Trash2 className="size-4" />
                                </AsyncButton>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
            <section aria-labelledby="receber">
              <h2 id="receber" className="mb-3 font-display text-lg font-bold">
                A receber <span className="font-sans text-sm font-normal text-muted">({s.receivables.length})</span>
              </h2>
              {s.receivables.length === 0 ? (
                <p className="card p-4 text-sm text-muted">Nada pendente no período.</p>
              ) : (
                <ul className="card divide-y divide-line/60">
                  {s.receivables.map((r) => (
                    <li key={`${r.type}-${r.id}`} className="flex items-center gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold">{r.description}</p>
                        <p className="text-xs text-muted">
                          {dateBR(r.date)} {r.time} {r.overdue && <Badge tone="yellow">Já jogou / entregue</Badge>}
                        </p>
                      </div>
                      <span className="font-semibold tabular-nums">{money(r.amountCents)}</span>
                      {r.phone && (
                        <a
                          className="rounded-lg p-1.5 text-muted hover:bg-sand hover:text-ink"
                          href={whatsappUrl(r.phone, `Olá! Ficou em aberto ${r.description.split(' · ')[0].toLowerCase()} no valor de ${money(r.amountCents)}. Pode pagar por Pix ou na arena.`)}
                          target="_blank"
                          rel="noreferrer"
                          aria-label="Cobrar pelo WhatsApp"
                          title="Cobrar pelo WhatsApp"
                        >
                          <MessageCircle className="size-4" />
                        </a>
                      )}
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setReceiving(r)}>
                        Receber
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        </>
      )}

      {entry && <EntryModal entry={entry} setEntry={setEntry} onDone={() => { setEntry(null); data.reload(); }} />}
      {closing && s && <CloseModal date={range.from} expected={s.totals.cashExpectedCents} onClose={() => setClosing(false)} onDone={() => { setClosing(false); data.reload(); }} />}
      {receiving && <ReceiveModal item={receiving} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); data.reload(); }} />}
    </>
  );
}

function Total({ label, value, icon: Icon, tone, strong, hint }) {
  return (
    <div className={`card p-3.5 ${strong ? 'border-ink bg-ink text-white' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <p className={`eyebrow ${strong ? 'text-white/60' : ''}`}>
          {label}
          {hint ? <span className="normal-case tracking-normal"> · {hint}</span> : ''}
        </p>
        <span className={`flex size-6 items-center justify-center rounded ${strong ? 'bg-white/10 text-brand-2' : tone}`}>
          <Icon className="size-3.5" aria-hidden="true" />
        </span>
      </div>
      <p className={`mt-2 font-display text-xl font-bold tabular-nums ${!strong && value < 0 ? 'text-red-700' : ''}`}>{money(value)}</p>
    </div>
  );
}

function Bars({ rows, empty }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  const max = Math.max(...rows.map((r) => Math.abs(r.value)));
  return (
    <ul className="flex flex-col gap-3">
      {rows.map((r) => (
        <li key={r.label}>
          <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
            <span>
              {r.label}
              {r.sub && <span className="ml-2 text-xs text-muted">{r.sub}</span>}
            </span>
            <span className={`font-semibold tabular-nums ${r.value < 0 ? 'text-red-700' : ''}`}>{money(r.value)}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-sand-2">
            <div className={`h-full rounded-full ${r.value < 0 ? 'bg-red-400' : 'bg-brand'}`} style={{ width: `${Math.max(2, (Math.abs(r.value) / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

function Daily({ days }) {
  const max = Math.max(1, ...days.map((d) => Math.max(d.inCents, d.outCents)));
  const step = days.length > 16 ? Math.ceil(days.length / 10) : 1;
  return (
    <section className="card mt-6 p-5" aria-labelledby="dia">
      <div className="mb-4 flex items-center justify-between">
        <h2 id="dia" className="font-display text-base font-bold">Dia a dia</h2>
        <span className="flex gap-3 text-xs text-muted">
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-brand" /> Entradas</span>
          <span className="flex items-center gap-1"><span className="size-2.5 rounded-sm bg-red-400" /> Saídas</span>
        </span>
      </div>
      <div className="flex h-44 items-end gap-1" role="img" aria-label={days.map((d) => `${dateBR(d.date)}: entradas ${money(d.inCents)}, saídas ${money(d.outCents)}`).join('; ')}>
        {days.map((d, i) => (
          <div key={d.date} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1" title={`${dateBR(d.date)} · entradas ${money(d.inCents)} · saídas ${money(d.outCents)}`}>
            <div className="flex w-full flex-1 items-end justify-center gap-0.5">
              <div className="w-full max-w-5 rounded-t bg-brand" style={{ height: `${(d.inCents / max) * 100}%` }} />
              {d.outCents > 0 && <div className="w-full max-w-5 rounded-t bg-red-400" style={{ height: `${(d.outCents / max) * 100}%` }} />}
            </div>
            <span className="h-4 text-[10px] text-muted tabular-nums">{i % step === 0 ? dateBR(d.date).slice(0, 5) : ''}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function ClosingCard({ date, summary, isAdmin, onClose, onReopen }) {
  const closed = summary.closings.find((c) => c.date === date);
  const expected = summary.totals.cashExpectedCents;
  if (closed) {
    const diff = closed.countedCashCents - closed.expectedCashCents;
    return (
      <section className="card mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 border-l-4 border-l-brand p-5">
        <div className="flex items-center gap-3">
          <Lock className="size-4 text-brand" aria-hidden="true" />
          <div>
            <p className="font-display font-bold">Caixa fechado</p>
            <p className="text-xs text-muted">
              por {closed.userName || '—'} · {dateTimeBR(closed.closedAt)}
            </p>
          </div>
        </div>
        <Kv label="Dinheiro esperado" value={money(closed.expectedCashCents)} />
        <Kv label="Dinheiro contado" value={money(closed.countedCashCents)} />
        <Kv label="Diferença" value={diff === 0 ? 'Bateu' : money(diff)} tone={diff === 0 ? 'text-green-800' : 'text-red-700'} />
        {closed.notes && <p className="text-sm text-muted">“{closed.notes}”</p>}
        {isAdmin && (
          <AsyncButton className="btn-ghost btn-sm ml-auto" confirm="Reabrir o caixa deste dia para corrigir lançamentos?" onClick={() => onReopen(closed)}>
            <Unlock className="size-4" /> Reabrir
          </AsyncButton>
        )}
      </section>
    );
  }
  return (
    <section className="card mt-4 flex flex-wrap items-center gap-x-8 gap-y-3 p-5">
      <div className="flex items-center gap-3">
        <Unlock className="size-4 text-muted" aria-hidden="true" />
        <div>
          <p className="font-display font-bold">Caixa aberto</p>
          <p className="text-xs text-muted">Feche no fim do expediente conferindo o dinheiro da gaveta.</p>
        </div>
      </div>
      <Kv label="Dinheiro esperado na gaveta" value={money(expected)} />
      <button type="button" className="btn-brand ml-auto" onClick={onClose}>
        <Lock className="size-4" /> Fechar caixa de {date === todayISO() ? 'hoje' : dateBR(date)}
      </button>
    </section>
  );
}

const Kv = ({ label, value, tone = '' }) => (
  <div>
    <p className="text-xs text-muted">{label}</p>
    <p className={`font-display text-lg font-bold tabular-nums ${tone}`}>{value}</p>
  </div>
);

function EntryModal({ entry, setEntry, onDone }) {
  const toast = useToast();
  const cats = entry.kind === 'IN' ? CASH_IN : CASH_OUT;
  return (
    <Modal
      open
      onClose={() => setEntry(null)}
      title="Novo lançamento"
      footer={
        <AsyncButton
          disabled={!entry.description || !entry.amount}
          onClick={async () => {
            try {
              await api.post('/admin/finance/entries', {
                kind: entry.kind, category: entry.category, description: entry.description, amountCents: centsFromInput(entry.amount),
                paymentMethod: entry.paymentMethod, date: entry.date,
              });
              toast.success(entry.kind === 'IN' ? 'Entrada lançada' : 'Saída lançada');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Lançar {entry.kind === 'IN' ? 'entrada' : 'saída'}
        </AsyncButton>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex gap-2 sm:col-span-2" role="radiogroup" aria-label="Tipo">
          {[
            ['IN', 'Entrada', 'Mensalidade, aula, day use…'],
            ['OUT', 'Saída', 'Despesa, fornecedor, retirada…'],
          ].map(([k, l, d]) => (
            <button
              key={k}
              type="button"
              role="radio"
              aria-checked={entry.kind === k}
              onClick={() => setEntry({ ...entry, kind: k, category: Object.keys(k === 'IN' ? CASH_IN : CASH_OUT)[0] })}
              className={`flex-1 rounded-2xl border-2 p-3 text-left ${entry.kind === k ? (k === 'IN' ? 'border-brand bg-brand/5' : 'border-red-400 bg-red-50') : 'border-line'}`}
            >
              <span className="block font-semibold">{l}</span>
              <span className="text-xs text-muted">{d}</span>
            </button>
          ))}
        </div>
        <Field label="Categoria">
          <Select value={entry.category} onChange={(e) => setEntry({ ...entry, category: e.target.value })}>
            {Object.entries(cats).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Valor (R$)">
          <Input inputMode="decimal" placeholder="250,00" value={entry.amount} onChange={(e) => setEntry({ ...entry, amount: e.target.value })} />
        </Field>
        <Field label="Descrição" className="sm:col-span-2">
          <Input
            placeholder={entry.kind === 'IN' ? 'Ex.: Mensalidade turma terça - João' : 'Ex.: Distribuidora de bebidas'}
            value={entry.description}
            onChange={(e) => setEntry({ ...entry, description: e.target.value })}
          />
        </Field>
        <Field label="Forma de pagamento">
          <Select value={entry.paymentMethod} onChange={(e) => setEntry({ ...entry, paymentMethod: e.target.value })}>
            {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Dia">
          <Input type="date" max={todayISO()} value={entry.date} onChange={(e) => setEntry({ ...entry, date: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function CloseModal({ date, expected, onClose, onDone }) {
  const toast = useToast();
  const [counted, setCounted] = useState('');
  const [notes, setNotes] = useState('');
  const diff = counted === '' ? null : centsFromInput(counted) - expected;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Fechar caixa de ${date === todayISO() ? 'hoje' : dateBR(date)}`}
      size="sm"
      footer={
        <AsyncButton
          className="btn-brand"
          disabled={counted === ''}
          onClick={async () => {
            try {
              await api.post('/admin/finance/closings', { date, countedCashCents: centsFromInput(counted), notes: notes || undefined });
              toast.success('Caixa fechado');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Fechar caixa
        </AsyncButton>
      }
    >
      <div className="grid gap-4">
        <div className="rounded-2xl bg-sand p-4">
          <p className="text-xs text-muted">O sistema espera em dinheiro</p>
          <p className="font-display text-2xl font-bold tabular-nums">{money(expected)}</p>
          <p className="mt-1 text-xs text-muted">Recebimentos em dinheiro menos saídas em dinheiro do dia.</p>
        </div>
        <Field label="Quanto tem na gaveta (R$)">
          <Input inputMode="decimal" autoFocus value={counted} onChange={(e) => setCounted(e.target.value)} placeholder="0,00" />
        </Field>
        {diff !== null && (
          <p className={`rounded-xl p-3 text-sm font-semibold ${diff === 0 ? 'bg-green-50 text-green-800' : 'bg-red-50 text-red-800'}`} aria-live="polite">
            {diff === 0 ? 'O caixa bateu.' : diff > 0 ? `Sobrando ${money(diff)}.` : `Faltando ${money(-diff)}.`}
          </p>
        )}
        <Field label="Observação (opcional)">
          <Textarea rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ex.: troco usado para gelo" />
        </Field>
        <p className="text-xs text-muted">Depois de fechado, lançamentos deste dia só mudam se o administrador reabrir o caixa.</p>
      </div>
    </Modal>
  );
}

function ReceiveModal({ item, onClose, onDone }) {
  const toast = useToast();
  const [method, setMethod] = useState('PIX');
  return (
    <Modal
      open
      onClose={onClose}
      title="Registrar recebimento"
      size="sm"
      footer={
        <AsyncButton
          onClick={async () => {
            try {
              if (item.type === 'BOOKING') await api.put(`/admin/bookings/${item.id}`, { paid: true, paymentMethod: method });
              else await api.put(`/admin/menu/orders/${item.id}/payment`, { paid: true, paymentMethod: method });
              toast.success('Recebimento registrado');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Receber {money(item.amountCents)}
        </AsyncButton>
      }
    >
      <p className="mb-4 text-sm">{item.description}</p>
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
