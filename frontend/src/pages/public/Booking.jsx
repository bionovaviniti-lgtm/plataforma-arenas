import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { CalendarCheck, Hourglass } from 'lucide-react';
import { publicApi, arenaSlug } from '../../lib/api.js';
import { useArena, useLoad, useToast } from '../../lib/context.jsx';
import { money, todayISO, addDaysISO, dayLabel, SPORTS } from '../../lib/format.js';
import { Spinner, ErrorBox, Empty, Modal, Field, Input, Textarea, AsyncButton } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

const MAX_SLOTS = 4;
const STORE = `bookings:${arenaSlug}`;
export const myBookings = {
  list() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || '[]');
    } catch {
      return [];
    }
  },
  add(b) {
    try {
      const list = [b, ...this.list().filter((x) => x.code !== b.code)].slice(0, 10);
      localStorage.setItem(STORE, JSON.stringify(list));
    } catch {
      /* armazenamento indisponível */
    }
  },
};

export default function Booking() {
  const { arena } = useArena();
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const [date, setDate] = useState(() => (/^\d{4}-\d{2}-\d{2}$/.test(params.get('data') || '') && params.get('data') >= todayISO() ? params.get('data') : todayISO()));
  const [waitFor, setWaitFor] = useState(null);
  const [sport, setSport] = useState('');
  const [sel, setSel] = useState(null); // { courtId, courtName, slots: [...] }
  const [form, setForm] = useState(null);
  const avail = useLoad(() => publicApi.get(`/public/bookings/availability?date=${date}${sport ? `&sport=${sport}` : ''}`).then((r) => r.data), [date, sport]);
  const maxDays = avail.data?.settings?.maxDaysAhead ?? 14;
  const days = useMemo(() => Array.from({ length: Math.min(maxDays + 1, 30) }, (_, i) => addDaysISO(todayISO(), i)), [maxDays]);
  const recent = myBookings.list().filter((b) => b.date >= todayISO());

  const pick = (court, slot) => {
    const sameCourt = sel?.courtId === court.court.id;
    if (sameCourt && sel.slots.length < MAX_SLOTS) {
      const last = sel.slots[sel.slots.length - 1];
      if (slot.start === last.end) return setSel({ ...sel, slots: [...sel.slots, slot] });
      if (sel.slots.length === 1 && slot.start === sel.slots[0].start) return setSel(null);
    }
    setSel({ courtId: court.court.id, courtName: court.court.name, slots: [slot] });
  };
  const total = sel?.slots.reduce((s, x) => s + x.priceCents, 0) || 0;

  return (
    <>
      <PortalHero title="Reservar quadra" subtitle="Escolha o dia e o horário. Toque nos horários seguintes para reservar mais tempo.">
        <div className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4 pb-1" aria-label="Dia">
          {days.map((d) => (
            <button
              key={d}
              type="button"
              aria-pressed={d === date}
              onClick={() => {
                setDate(d);
                setSel(null);
              }}
              className={`flex w-16 shrink-0 flex-col items-center rounded-2xl py-2.5 ${d === date ? 'bg-brand-2 text-ink' : 'bg-white/10 text-white/80 hover:bg-white/20'}`}
            >
              <span className="text-xs">{d === todayISO() ? 'Hoje' : dayLabel(d).split(' ')[0]}</span>
              <span className="font-display text-xl font-extrabold">{d.slice(8)}</span>
            </button>
          ))}
        </div>
        {arena.sports.length > 1 && (
          <div className="mt-4 flex flex-wrap gap-2">
            {[['', 'Todos os esportes'], ...arena.sports.map((s) => [s, SPORTS[s]])].map(([k, l]) => (
              <button
                key={k}
                type="button"
                aria-pressed={sport === k}
                onClick={() => {
                  setSport(k);
                  setSel(null);
                }}
                className={`rounded-full border px-3 py-1.5 text-sm ${sport === k ? 'border-white bg-white text-ink' : 'border-white/25 text-white/80'}`}
              >
                {l}
              </button>
            ))}
          </div>
        )}
      </PortalHero>

      <div className="mx-auto max-w-6xl px-4 py-6">
        {recent.length > 0 && (
          <div className="mb-6 flex flex-wrap items-center gap-2 text-sm">
            <span className="text-muted">Suas reservas:</span>
            {recent.map((b) => (
              <Link key={b.code} to={`/reserva/${b.code}`} className="rounded-full bg-white px-3 py-1 font-semibold ring-1 ring-line hover:ring-brand">
                {dayLabel(b.date)} {b.start} · {b.court}
              </Link>
            ))}
          </div>
        )}
        {avail.loading ? (
          <Spinner />
        ) : avail.error ? (
          <ErrorBox message={avail.error} onRetry={avail.reload} />
        ) : avail.data.courts.length === 0 ? (
          <Empty title="Nenhuma quadra para esse filtro" />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {avail.data.courts.map((c) => {
              const free = c.slots.filter((s) => s.status === 'FREE').length;
              return (
                <section key={c.court.id} className="card p-4" aria-label={c.court.name}>
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <h2 className="font-display text-lg font-bold">{c.court.name}</h2>
                    <span className="text-xs text-muted">{c.court.sports.map((s) => SPORTS[s]).join(' · ')}</span>
                  </div>
                  {c.slots.length === 0 ? (
                    <p className="text-sm text-muted">Fechada neste dia.</p>
                  ) : free === 0 ? (
                    <p className="text-sm text-muted">Sem horários livres neste dia.</p>
                  ) : null}
                  <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {c.slots.map((s) => {
                      const chosen = sel?.courtId === c.court.id && sel.slots.some((x) => x.start === s.start);
                      const ok = s.status === 'FREE';
                      const busy = s.status === 'BUSY';
                      return (
                        <button
                          key={s.start}
                          type="button"
                          disabled={!ok && !busy}
                          aria-pressed={ok ? chosen : undefined}
                          aria-label={busy ? `${s.start} ocupado: entrar na lista de espera` : undefined}
                          onClick={() => (busy ? setWaitFor({ court: c.court, slot: s, customerName: '', customerPhone: '' }) : pick(c, s))}
                          className={`rounded-xl border px-2 py-2 text-center text-sm transition ${
                            chosen ? 'border-ink bg-ink text-white' : ok ? 'border-line bg-white hover:border-brand' : busy ? 'border-transparent bg-sand-2/70 text-ink/45 hover:bg-sand-2' : 'border-transparent bg-sand-2/50 text-ink/35 line-through'
                          }`}
                        >
                          <span className="block font-semibold tabular-nums">{s.start}</span>
                          <span className={`block text-[11px] ${chosen ? 'text-white/70' : 'text-muted'}`}>{ok ? money(s.priceCents) : busy ? 'ocupado · fila' : 'indisponível'}</span>
                        </button>
                      );
                    })}
                  </div>
                </section>
              );
            })}
          </div>
        )}
      </div>

      {sel && (
        <div className="fixed inset-x-0 bottom-16 z-20 px-4 md:bottom-4">
          <div className="mx-auto flex max-w-xl items-center gap-3 rounded-2xl bg-ink p-3 pl-5 text-white shadow-2xl">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">
                {sel.courtName} · {sel.slots[0].start}–{sel.slots[sel.slots.length - 1].end}
              </p>
              <p className="text-xs text-white/70">
                {dayLabel(date)} · {money(total)}
              </p>
            </div>
            <button type="button" className="btn-brand" onClick={() => setForm({ customerName: '', customerPhone: '', notes: '' })}>
              Continuar
            </button>
          </div>
        </div>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title="Seus dados"
        size="sm"
        footer={
          <AsyncButton
            className="btn-brand w-full"
            disabled={!form?.customerName || !form?.customerPhone}
            onClick={async () => {
              try {
                const { data } = await publicApi.post('/public/bookings', {
                  courtId: sel.courtId, date, start: sel.slots[0].start, slots: sel.slots.length,
                  customerName: form.customerName, customerPhone: form.customerPhone,
                  ...(sport ? { sport } : arena.sports.length === 1 ? { sport: arena.sports[0] } : {}),
                  ...(form.notes ? { notes: form.notes } : {}),
                });
                myBookings.add({ code: data.code, date: data.date, start: data.start, court: sel.courtName });
                navigate(`/reserva/${data.code}`, { state: { justCreated: true } });
              } catch (err) {
                toast.fromError(err);
                avail.reload();
                setSel(null);
                setForm(null);
              }
            }}
          >
            <CalendarCheck className="size-4" /> Reservar {money(total)}
          </AsyncButton>
        }
      >
        {form && (
          <div className="grid gap-4">
            <p className="rounded-xl bg-sand p-3 text-sm">
              {sel.courtName} · {dayLabel(date)} · {sel.slots[0].start}–{sel.slots[sel.slots.length - 1].end}
            </p>
            <Field label="Nome">
              <Input autoComplete="name" value={form.customerName} onChange={(e) => setForm({ ...form, customerName: e.target.value })} />
            </Field>
            <Field label="WhatsApp com DDD" hint="A arena usa para confirmar a reserva.">
              <Input type="tel" autoComplete="tel" inputMode="tel" placeholder="(45) 99999-0000" value={form.customerPhone} onChange={(e) => setForm({ ...form, customerPhone: e.target.value })} />
            </Field>
            <Field label="Observação (opcional)">
              <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </Field>
            {avail.data?.settings?.requireConfirmation !== false && <p className="text-xs text-muted">A reserva fica pendente até a arena confirmar.</p>}
          </div>
        )}
      </Modal>
      <Modal
        open={Boolean(waitFor)}
        onClose={() => setWaitFor(null)}
        title="Horário ocupado"
        size="sm"
        footer={
          <AsyncButton
            className="btn-primary w-full"
            disabled={!waitFor?.customerName || !waitFor?.customerPhone}
            onClick={async () => {
              try {
                const { data } = await publicApi.post('/public/bookings/waitlist', {
                  courtId: waitFor.court.id, date, start: waitFor.slot.start, customerName: waitFor.customerName, customerPhone: waitFor.customerPhone,
                });
                navigate(`/espera/${data.code}`, { state: { justJoined: true } });
              } catch (err) {
                if (err.response?.data?.error?.code === 'ALREADY_WAITING') navigate(`/espera/${err.response.data.error.details.code}`);
                else toast.fromError(err);
              }
            }}
          >
            <Hourglass className="size-4" /> Entrar na lista de espera
          </AsyncButton>
        }
      >
        {waitFor && (
          <div className="grid gap-4">
            <p className="rounded-xl bg-sand p-3 text-sm">
              <strong>{waitFor.court.name}</strong> · {dayLabel(date)} · {waitFor.slot.start}–{waitFor.slot.end}
            </p>
            <p className="text-sm text-muted">Se a reserva for cancelada, você vê aqui no seu código e a arena te avisa no WhatsApp, na ordem da fila.</p>
            <Field label="Nome">
              <Input autoComplete="name" value={waitFor.customerName} onChange={(e) => setWaitFor({ ...waitFor, customerName: e.target.value })} />
            </Field>
            <Field label="WhatsApp com DDD">
              <Input type="tel" inputMode="tel" autoComplete="tel" placeholder="(45) 99999-0000" value={waitFor.customerPhone} onChange={(e) => setWaitFor({ ...waitFor, customerPhone: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}

