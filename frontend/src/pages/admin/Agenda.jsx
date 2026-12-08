import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Plus, Ban, Hourglass } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { addDaysISO, dayLabel, money, todayISO, BOOKING_STATUS, SPORTS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Badge } from '../../components/ui.jsx';
import { BookingModal, NewBookingModal, BlockModal } from './bookingModals.jsx';

const SLOT_STYLE = {
  FREE: 'border-dashed border-line bg-white text-muted hover:border-brand hover:text-ink',
  PENDING: 'border-amber-300 bg-amber-50 text-amber-900',
  CONFIRMED: 'border-brand/40 bg-brand/10 text-ink',
  COMPLETED: 'border-line bg-sand-2 text-muted',
  NO_SHOW: 'border-red-200 bg-red-50 text-red-800',
  BLOCK: 'border-stone-300 bg-stone-200 text-stone-700',
};

export default function Agenda() {
  const toast = useToast();
  const [date, setDate] = useState(todayISO());
  const agenda = useLoad(() => api.get(`/admin/agenda?date=${date}`).then((r) => r.data), [date]);
  const [selected, setSelected] = useState(null);
  const [creating, setCreating] = useState(null);
  const [blocking, setBlocking] = useState(false);

  useEffect(() => {
    // novas reservas do portal aparecem sozinhas
    const t = setInterval(() => document.visibilityState === 'visible' && agenda.reload({ silent: true }), 30000);
    return () => clearInterval(t);
  }, [agenda]);

  const waitingAt = (courtId, start) =>
    (agenda.data?.waitlist || []).filter((w) => w.courtId === courtId && w.start <= start && w.end > start).length;
  const freed = (agenda.data?.waitlist || []).filter((w) => w.status === 'NOTIFIED');

  const bookingAt = (courtId, start) =>
    agenda.data?.bookings.find((b) => b.courtId === courtId && ['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'].includes(b.status) && b.start <= start && b.end > start);

  return (
    <>
      <PageHeader
        title="Agenda do dia"
        subtitle="Clique num horário livre para reservar, ou numa reserva para confirmar, cancelar ou registrar pagamento."
        actions={
          <>
            <button type="button" className="btn-ghost" onClick={() => setBlocking(true)}>
              <Ban className="size-4" /> Bloquear quadras
            </button>
            <button type="button" className="btn-primary" onClick={() => setCreating({ date })}>
              <Plus className="size-4" /> Nova reserva
            </button>
          </>
        }
      />
      <div className="mb-4 flex items-center gap-2">
        <button type="button" className="btn-ghost btn-sm" onClick={() => setDate(addDaysISO(date, -1))} aria-label="Dia anterior">
          <ChevronLeft className="size-4" />
        </button>
        <input type="date" className="input w-44" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Data" />
        <button type="button" className="btn-ghost btn-sm" onClick={() => setDate(addDaysISO(date, 1))} aria-label="Próximo dia">
          <ChevronRight className="size-4" />
        </button>
        <span className="font-display text-sm font-bold">{dayLabel(date)}</span>
        {date !== todayISO() && (
          <button type="button" className="btn-ghost btn-sm" onClick={() => setDate(todayISO())}>
            Hoje
          </button>
        )}
      </div>

      {freed.length > 0 && (
        <Link to="/painel/lista-de-espera" className="mb-4 flex items-center gap-3 rounded-2xl bg-amber-100 px-4 py-3 text-sm text-amber-950 ring-1 ring-amber-300 hover:ring-amber-500">
          <Hourglass className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            <strong>Horário liberou:</strong> {freed.length} pessoa(s) da lista de espera podem ser avisadas para reservar.
          </span>
          <span className="font-semibold">Avisar</span>
        </Link>
      )}
      {agenda.loading && !agenda.data ? (
        <Spinner />
      ) : agenda.error ? (
        <ErrorBox message={agenda.error} onRetry={agenda.reload} />
      ) : agenda.data.courts.length === 0 ? (
        <Empty title="Nenhuma quadra ativa">Cadastre as quadras e os horários de funcionamento em Quadras e horários.</Empty>
      ) : (
        <div className="overflow-x-auto pb-2">
          <div className="grid min-w-max gap-4" style={{ gridTemplateColumns: `repeat(${agenda.data.courts.length}, minmax(220px, 1fr))` }}>
            {agenda.data.courts.map(({ court, slots }) => (
              <section key={court.id} aria-label={court.name}>
                <div className="mb-2 rounded-xl bg-ink px-3 py-2 text-white">
                  <p className="font-display text-sm font-bold">{court.name}</p>
                  <p className="text-xs text-white/60">{court.sports.map((s) => SPORTS[s]).join(', ')}</p>
                </div>
                {slots.length === 0 && <p className="text-sm text-muted">Fechada neste dia.</p>}
                <ul className="flex flex-col gap-1.5">
                  {slots.map((s) => {
                    const b = bookingAt(court.id, s.start);
                    const kind = s.block ? 'BLOCK' : b ? b.status : 'FREE';
                    return (
                      <li key={s.start}>
                        <button
                          type="button"
                          className={`flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left text-sm transition ${SLOT_STYLE[kind]}`}
                          onClick={() => {
                            if (s.block) toast.error(`Bloqueado: ${s.block.reason}`);
                            else if (b) setSelected({ ...b, date });
                            else setCreating({ date, courtId: court.id, start: s.start, end: s.end, priceCents: s.priceCents });
                          }}
                        >
                          <span className="w-12 shrink-0 font-semibold tabular-nums">{s.start}</span>
                          <span className="min-w-0 flex-1 truncate">
                            {s.block ? s.block.reason : b ? b.customerName : `Livre · ${money(s.priceCents)}`}
                          </span>
                          {b?.status === 'PENDING' && <Badge tone="yellow">Confirmar</Badge>}
                          {b?.paid && <Badge tone="green">Pago</Badge>}
                          {waitingAt(court.id, s.start) > 0 && (
                            <span className="inline-flex items-center gap-0.5 rounded-full bg-ink px-1.5 py-0.5 text-[10px] font-bold text-white" title="Pessoas na lista de espera deste horário">
                              <Hourglass className="size-3" aria-hidden="true" />
                              {waitingAt(court.id, s.start)}
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </div>
      )}
      <ul className="mt-4 flex flex-wrap gap-3 text-xs text-muted">
        {['PENDING', 'CONFIRMED', 'COMPLETED', 'NO_SHOW'].map((k) => (
          <li key={k} className="flex items-center gap-1.5">
            <span className={`size-3 rounded border ${SLOT_STYLE[k]}`} /> {BOOKING_STATUS[k]}
          </li>
        ))}
      </ul>

      {selected && <BookingModal booking={selected} onClose={() => setSelected(null)} onChanged={() => { setSelected(null); agenda.reload(); }} />}
      {creating && (
        <NewBookingModal initial={creating} courts={agenda.data?.courts.map((c) => c.court) || []} onClose={() => setCreating(null)} onCreated={() => { setCreating(null); agenda.reload(); }} />
      )}
      {blocking && <BlockModal date={date} courts={agenda.data?.courts.map((c) => c.court) || []} onClose={() => setBlocking(false)} onDone={() => { setBlocking(false); agenda.reload(); }} />}
    </>
  );
}
