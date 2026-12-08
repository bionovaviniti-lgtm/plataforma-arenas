// Janelas da agenda: detalhes da reserva, nova reserva (avulsa ou mensalista) e bloqueio
import { useState } from 'react';
import { Phone, MessageCircle } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useToast } from '../../lib/context.jsx';
import { BOOKING_STATUS, dateBR, money, centsFromInput, inputFromCents, SPORTS, PAYMENT_METHODS } from '../../lib/format.js';
import { Modal, Field, Input, Select, Textarea, Checkbox, AsyncButton, Badge } from '../../components/ui.jsx';

const TONE = { PENDING: 'yellow', CONFIRMED: 'green', CANCELLED: 'gray', COMPLETED: 'blue', NO_SHOW: 'red' };
const phoneText = (p) => (p ? `(${p.slice(0, 2)}) ${p.slice(2, -4)}-${p.slice(-4)}` : '');

export function BookingModal({ booking, onClose, onChanged }) {
  const toast = useToast();
  const [reason, setReason] = useState('');
  const [method, setMethod] = useState(booking.paymentMethod || 'PIX');
  const status = async (s, extra = {}) => {
    try {
      await api.put(`/admin/bookings/${booking.id}/status`, { status: s, ...extra });
      toast.success(`Reserva: ${BOOKING_STATUS[s].toLowerCase()}`);
      onChanged();
    } catch (err) {
      toast.fromError(err);
    }
  };
  const active = ['PENDING', 'CONFIRMED'].includes(booking.status);
  return (
    <Modal open onClose={onClose} title={booking.customerName} size="sm">
      <div className="flex flex-col gap-3 text-sm">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={TONE[booking.status]}>{BOOKING_STATUS[booking.status]}</Badge>
          {booking.seriesId && <Badge tone="blue">Horário fixo</Badge>}
          {booking.source === 'ONLINE' && <Badge>Pelo portal</Badge>}
        </div>
        <p>
          <strong>{booking.court?.name}</strong> · {dateBR(booking.date || booking.startsAt)} · {booking.start}–{booking.end}
        </p>
        <p>
          Valor: <strong>{money(booking.priceCents)}</strong>{' '}
          {booking.paid ? <Badge tone="green">Pago · {PAYMENT_METHODS[booking.paymentMethod] || 'forma não informada'}</Badge> : <Badge tone="yellow">A receber</Badge>}
        </p>
        {booking.customerPhone && (
          <p className="flex flex-wrap items-center gap-3">
            <a href={`tel:+55${booking.customerPhone}`} className="inline-flex items-center gap-1 font-semibold text-brand">
              <Phone className="size-4" aria-hidden="true" /> {phoneText(booking.customerPhone)}
            </a>
            <a href={`https://wa.me/55${booking.customerPhone}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-semibold text-brand">
              <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
            </a>
          </p>
        )}
        {booking.notes && <p className="rounded-xl bg-sand p-3">{booking.notes}</p>}
        <p className="text-xs text-muted">Código: {booking.code}</p>

        <div className="mt-2 flex flex-wrap gap-2">
          {booking.status === 'PENDING' && (
            <AsyncButton className="btn-brand" onClick={() => status('CONFIRMED')}>
              Confirmar reserva
            </AsyncButton>
          )}
          {booking.status === 'CONFIRMED' && (
            <>
              <AsyncButton className="btn-primary" onClick={() => status('COMPLETED')}>
                Concluída
              </AsyncButton>
              <AsyncButton className="btn-ghost" onClick={() => status('NO_SHOW')}>
                Não compareceu
              </AsyncButton>
            </>
          )}
        </div>
        {booking.status !== 'CANCELLED' && (
          <div className="flex flex-wrap items-end gap-2 rounded-2xl bg-sand p-3">
            {!booking.paid && (
              <Field label="Forma de pagamento" className="min-w-40 flex-1">
                <Select value={method} onChange={(e) => setMethod(e.target.value)}>
                  {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <AsyncButton
              className={booking.paid ? 'btn-ghost' : 'btn-primary'}
              onClick={async () => {
                try {
                  await api.put(`/admin/bookings/${booking.id}`, booking.paid ? { paid: false } : { paid: true, paymentMethod: method });
                  toast.success(booking.paid ? 'Pagamento desfeito' : 'Pagamento registrado no caixa');
                  onChanged();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              {booking.paid ? 'Desfazer pagamento' : `Receber ${money(booking.priceCents)}`}
            </AsyncButton>
          </div>
        )}
        {active && (
          <div className="mt-2 border-t border-line pt-3">
            <Field label="Motivo do cancelamento (opcional)">
              <Input value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
            <div className="mt-2 flex flex-wrap gap-2">
              <AsyncButton className="btn-danger" onClick={() => status('CANCELLED', { reason })}>
                Cancelar reserva
              </AsyncButton>
              {booking.seriesId && (
                <AsyncButton
                  className="btn-ghost text-red-700"
                  confirm="Cancelar esta e todas as próximas reservas deste horário fixo?"
                  onClick={async () => {
                    try {
                      const { data } = await api.post(`/admin/bookings/${booking.id}/cancel-series`, { reason });
                      toast.success(`${data.cancelled} reserva(s) canceladas`);
                      onChanged();
                    } catch (err) {
                      toast.fromError(err);
                    }
                  }}
                >
                  Encerrar horário fixo
                </AsyncButton>
              )}
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

export function NewBookingModal({ initial, courts, onClose, onCreated }) {
  const toast = useToast();
  const [form, setForm] = useState({
    courtId: initial.courtId || courts[0]?.id || '', date: initial.date, start: initial.start || '18:00', end: initial.end || '19:00',
    customerName: '', customerPhone: '', sport: '', price: inputFromCents(initial.priceCents || 0), paid: false, notes: '', repeat: false, repeatWeeks: 4,
  });
  const [conflicts, setConflicts] = useState(null);
  const court = courts.find((c) => c.id === Number(form.courtId));

  const submit = async (skipConflicts = false) => {
    try {
      const { data } = await api.post('/admin/bookings', {
        courtId: Number(form.courtId), date: form.date, start: form.start, end: form.end, customerName: form.customerName,
        customerPhone: form.customerPhone || undefined, sport: form.sport || undefined, priceCents: centsFromInput(form.price), paid: form.paid, paymentMethod: form.paid ? form.paymentMethod || 'PIX' : undefined,
        notes: form.notes, repeatWeeks: form.repeat ? Number(form.repeatWeeks) : 0, skipConflicts,
      });
      toast.success(data.created.length > 1 ? `${data.created.length} reservas criadas` : 'Reserva criada');
      onCreated();
    } catch (err) {
      const details = err.response?.data?.error?.details;
      if (err.response?.status === 409 && details?.conflicts) setConflicts(details.conflicts);
      else toast.fromError(err);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Nova reserva"
      footer={
        <>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          {conflicts ? (
            <AsyncButton className="btn-brand" onClick={() => submit(true)}>
              Criar só as datas livres
            </AsyncButton>
          ) : (
            <AsyncButton onClick={() => submit(false)} disabled={!form.customerName || !form.courtId}>
              Reservar
            </AsyncButton>
          )}
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Quadra">
          <Select value={form.courtId} onChange={(e) => setForm({ ...form, courtId: e.target.value })}>
            {courts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Data">
          <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
        </Field>
        <Field label="Início">
          <Input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
        </Field>
        <Field label="Fim">
          <Input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
        </Field>
        <Field label="Nome do cliente">
          <Input value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
        </Field>
        <Field label="Telefone com DDD">
          <Input value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} placeholder="(45) 99999-0000" />
        </Field>
        <Field label="Esporte">
          <Select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value })}>
            <option value="">—</option>
            {(court?.sports || []).map((s) => (
              <option key={s} value={s}>
                {SPORTS[s]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Valor (R$)">
          <Input inputMode="decimal" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Checkbox label="Já está pago" checked={form.paid} onChange={(v) => setForm({ ...form, paid: v })} />
          {form.paid && (
            <Select aria-label="Forma de pagamento" className="input min-h-9 w-40" value={form.paymentMethod || 'PIX'} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })}>
              {Object.entries(PAYMENT_METHODS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Checkbox label="Horário fixo (mensalista) por" checked={form.repeat} onChange={(v) => setForm({ ...form, repeat: v })} />
          <input
            className="input w-20"
            type="number"
            min="1"
            max="52"
            disabled={!form.repeat}
            value={form.repeatWeeks}
            onChange={(e) => setForm({ ...form, repeatWeeks: e.target.value })}
            aria-label="Semanas seguintes"
          />
          <span className="text-sm text-muted">semanas seguintes</span>
        </div>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
        </Field>
        {conflicts && (
          <div className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900 sm:col-span-2" role="alert">
            Estas datas já estão ocupadas: {conflicts.map((c) => dateBR(c.date)).join(', ')}. Você pode criar só as datas livres.
          </div>
        )}
      </div>
    </Modal>
  );
}

export function BlockModal({ date, courts, onClose, onDone }) {
  const toast = useToast();
  const [form, setForm] = useState({ date, start: '08:00', end: '12:00', reason: '', courtIds: courts.map((c) => c.id) });
  return (
    <Modal
      open
      onClose={onClose}
      title="Bloquear quadras"
      size="sm"
      footer={
        <AsyncButton
          disabled={!form.reason || !form.courtIds.length}
          onClick={async () => {
            try {
              const { data } = await api.post('/admin/blocks', form);
              toast.success(data.conflictingBookings.length ? `Bloqueado. Atenção: ${data.conflictingBookings.length} reserva(s) no período.` : 'Quadras bloqueadas');
              onDone();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Bloquear
        </AsyncButton>
      }
    >
      <div className="grid gap-4">
        <Field label="Motivo">
          <Input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} placeholder="Torneio, manutenção, evento" />
        </Field>
        <div className="grid grid-cols-3 gap-2">
          <Field label="Data">
            <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
          </Field>
          <Field label="De">
            <Input type="time" value={form.start} onChange={(e) => setForm({ ...form, start: e.target.value })} />
          </Field>
          <Field label="Até">
            <Input type="time" value={form.end} onChange={(e) => setForm({ ...form, end: e.target.value })} />
          </Field>
        </div>
        <fieldset>
          <legend className="label">Quadras</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {courts.map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                checked={form.courtIds.includes(c.id)}
                onChange={(v) => setForm({ ...form, courtIds: v ? [...form.courtIds, c.id] : form.courtIds.filter((x) => x !== c.id) })}
              />
            ))}
          </div>
        </fieldset>
      </div>
    </Modal>
  );
}
