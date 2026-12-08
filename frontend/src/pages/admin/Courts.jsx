import { useState } from 'react';
import { Plus, Pencil, Trash2, Copy } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { SPORTS, WEEKDAYS_SHORT, money, centsFromInput, inputFromCents } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Checkbox, Badge, AsyncButton } from '../../components/ui.jsx';

const defaultHours = () =>
  [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, open: true, openTime: '07:00', closeTime: '23:00', slotMinutes: 60, price: inputFromCents(weekday === 0 || weekday === 6 ? 12000 : 9000) }));

export default function Courts() {
  const toast = useToast();
  const { arena } = useAuth();
  const { data, loading, error, reload } = useLoad(() => api.get('/admin/courts').then((r) => r.data), []);
  const [form, setForm] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const edit = (c) => {
    const hours = [0, 1, 2, 3, 4, 5, 6].map((weekday) => {
      const h = c.hours.find((x) => x.weekday === weekday);
      return h
        ? { weekday, open: true, openTime: h.openTime, closeTime: h.closeTime, slotMinutes: h.slotMinutes, price: inputFromCents(h.priceCents) }
        : { weekday, open: false, openTime: '07:00', closeTime: '23:00', slotMinutes: 60, price: '0,00' };
    });
    setForm({ id: c.id, name: c.name, sports: c.sports, active: c.active, order: c.order, hours });
  };
  const setDay = (i, patch) => setForm({ ...form, hours: form.hours.map((h, j) => (j === i ? { ...h, ...patch } : h)) });

  const save = async () => {
    const body = {
      name: form.name, sports: form.sports, active: form.active, order: Number(form.order) || 0,
      hours: form.hours.filter((h) => h.open).map((h) => ({ weekday: h.weekday, openTime: h.openTime, closeTime: h.closeTime, slotMinutes: Number(h.slotMinutes), priceCents: centsFromInput(h.price) })),
    };
    try {
      if (form.id) await api.put(`/admin/courts/${form.id}`, body);
      else await api.post('/admin/courts', body);
      toast.success('Quadra salva');
      setForm(null);
      reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PageHeader
        title="Quadras e horários"
        subtitle="O funcionamento de cada dia gera os horários que os clientes veem no portal."
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm({ name: '', sports: arena.sports || ['BEACH_TENNIS'], active: true, order: data.length, hours: defaultHours() })}>
            <Plus className="size-4" /> Nova quadra
          </button>
        }
      />
      {data.length === 0 ? (
        <Empty title="Nenhuma quadra cadastrada">Cadastre as quadras para liberar o agendamento online.</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {data.map((c) => (
            <article key={c.id} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-display text-lg font-bold">{c.name}</h2>
                {!c.active && <Badge>Inativa</Badge>}
              </div>
              <p className="text-sm text-muted">{c.sports.map((s) => SPORTS[s]).join(', ')}</p>
              <ul className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                {[0, 1, 2, 3, 4, 5, 6].map((d) => {
                  const h = c.hours.find((x) => x.weekday === d);
                  return (
                    <li key={d} className="flex justify-between">
                      <span className="font-semibold">{WEEKDAYS_SHORT[d]}</span>
                      <span className="text-muted">{h ? `${h.openTime}–${h.closeTime} · ${money(h.priceCents)}` : 'fechada'}</span>
                    </li>
                  );
                })}
              </ul>
              <button type="button" className="btn-ghost btn-sm mt-4" onClick={() => edit(c)}>
                <Pencil className="size-3.5" /> Editar
              </button>
            </article>
          ))}
        </div>
      )}
      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? `Editar ${form.name}` : 'Nova quadra'}
        size="lg"
        footer={
          <>
            {form?.id && (
              <AsyncButton
                className="btn-ghost mr-auto text-red-700"
                confirm="Excluir esta quadra? Quadras com reservas no histórico só podem ser desativadas."
                onClick={async () => {
                  try {
                    await api.delete(`/admin/courts/${form.id}`);
                    setForm(null);
                    reload();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                <Trash2 className="size-4" /> Excluir
              </AsyncButton>
            )}
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={save} disabled={!form?.name || !form?.sports.length}>
              Salvar quadra
            </AsyncButton>
          </>
        }
      >
        {form && (
          <div className="flex flex-col gap-5">
            <div className="grid gap-4 sm:grid-cols-[1fr_120px]">
              <Field label="Nome">
                <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Quadra 1" />
              </Field>
              <Field label="Ordem">
                <Input type="number" value={form.order} onChange={(e) => setForm({ ...form, order: e.target.value })} />
              </Field>
            </div>
            <fieldset>
              <legend className="label">Esportes desta quadra</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(arena.sports || Object.keys(SPORTS)).map((s) => (
                  <Checkbox key={s} label={SPORTS[s]} checked={form.sports.includes(s)} onChange={(v) => setForm({ ...form, sports: v ? [...form.sports, s] : form.sports.filter((x) => x !== s) })} />
                ))}
              </div>
            </fieldset>
            <Checkbox label="Quadra ativa (aparece no portal)" checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />
            <fieldset>
              <legend className="label">Funcionamento</legend>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-xs text-muted">
                      <th className="pb-2 text-left font-semibold">Dia</th>
                      <th className="pb-2 text-left font-semibold">Abre</th>
                      <th className="pb-2 text-left font-semibold">Fecha</th>
                      <th className="pb-2 text-left font-semibold">Duração (min)</th>
                      <th className="pb-2 text-left font-semibold">Preço (R$)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.hours.map((h, i) => (
                      <tr key={h.weekday}>
                        <td className="py-1 pr-2">
                          <Checkbox label={WEEKDAYS_SHORT[h.weekday]} checked={h.open} onChange={(v) => setDay(i, { open: v })} />
                        </td>
                        <td className="py-1 pr-2">
                          <input type="time" className="input min-h-9" disabled={!h.open} value={h.openTime} onChange={(e) => setDay(i, { openTime: e.target.value })} aria-label={`Abertura ${WEEKDAYS_SHORT[h.weekday]}`} />
                        </td>
                        <td className="py-1 pr-2">
                          <input type="time" className="input min-h-9" disabled={!h.open} value={h.closeTime === '24:00' ? '00:00' : h.closeTime} onChange={(e) => setDay(i, { closeTime: e.target.value === '00:00' ? '24:00' : e.target.value })} aria-label={`Fechamento ${WEEKDAYS_SHORT[h.weekday]}`} />
                        </td>
                        <td className="py-1 pr-2">
                          <input type="number" className="input min-h-9 w-24" min="15" step="15" disabled={!h.open} value={h.slotMinutes} onChange={(e) => setDay(i, { slotMinutes: e.target.value })} aria-label={`Duração ${WEEKDAYS_SHORT[h.weekday]}`} />
                        </td>
                        <td className="py-1">
                          <input className="input min-h-9 w-28" inputMode="decimal" disabled={!h.open} value={h.price} onChange={(e) => setDay(i, { price: e.target.value })} aria-label={`Preço ${WEEKDAYS_SHORT[h.weekday]}`} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button
                type="button"
                className="btn-ghost btn-sm mt-2"
                onClick={() => setForm({ ...form, hours: form.hours.map((h) => ({ ...form.hours[1], weekday: h.weekday, open: form.hours[1].open })) })}
              >
                <Copy className="size-3.5" /> Copiar segunda-feira para todos os dias
              </button>
              <p className="mt-2 text-xs text-muted">Fechar à meia-noite: escolha 00:00. A duração precisa caber um número inteiro de vezes no período.</p>
            </fieldset>
          </div>
        )}
      </Modal>
    </>
  );
}
