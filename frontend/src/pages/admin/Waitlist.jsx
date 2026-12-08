import { useState } from 'react';
import { MessageCircle, Check, X } from 'lucide-react';
import { api, arenaSlug } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { dayLabel, dateTimeBR, phoneBR, whatsappUrl, WAITLIST_STATUS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Badge, AsyncButton, Tabs } from '../../components/ui.jsx';

const TONE = { WAITING: 'blue', NOTIFIED: 'yellow', BOOKED: 'green', CANCELLED: 'gray', EXPIRED: 'gray' };

// link do portal para a pessoa reservar o horário que liberou
export function bookingLink(date) {
  const url = new URL('/reservar', window.location.origin);
  url.searchParams.set('data', date);
  if (!import.meta.env.VITE_PLATFORM_DOMAIN && arenaSlug) url.searchParams.set('arena', arenaSlug);
  return url.toString();
}

export function waitlistMessage(e, arenaName) {
  return `Olá, ${e.customerName.split(' ')[0]}! Aqui é da ${arenaName}. O horário que você estava esperando liberou: ${e.court.name}, ${dayLabel(e.date)} às ${e.start}. Reserve pelo link: ${bookingLink(e.date)}`;
}

export default function Waitlist() {
  const toast = useToast();
  const { arena } = useAuth();
  const [view, setView] = useState('open');
  const list = useLoad(() => api.get(`/admin/waitlist${view === 'open' ? '' : `?status=${view}`}`).then((r) => r.data), [view]);

  const groups = [];
  for (const e of list.data || []) {
    const key = `${e.courtId}|${e.date}|${e.start}`;
    let g = groups.find((x) => x.key === key);
    if (!g) groups.push((g = { key, court: e.court, date: e.date, start: e.start, end: e.end, entries: [] }));
    g.entries.push(e);
  }
  const act = async (e, body, msg) => {
    try {
      await api.put(`/admin/waitlist/${e.id}`, body);
      if (msg) toast.success(msg);
      list.reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PageHeader
        title="Lista de espera"
        subtitle="Clientes esperando um horário ocupado. Quando uma reserva é cancelada, a fila daquele horário aparece como “Horário liberou”: avise pelo WhatsApp por ordem de chegada."
      />
      <Tabs
        value={view}
        onChange={setView}
        tabs={[
          { value: 'open', label: 'Na fila' },
          { value: 'BOOKED', label: 'Reservaram' },
          { value: 'CANCELLED', label: 'Saíram' },
          { value: 'EXPIRED', label: 'Horário passou' },
        ]}
      />
      {list.loading ? (
        <Spinner />
      ) : list.error ? (
        <ErrorBox message={list.error} onRetry={list.reload} />
      ) : groups.length === 0 ? (
        <Empty title={view === 'open' ? 'Ninguém na fila' : 'Nada por aqui'}>
          {view === 'open' && 'No portal, quem tocar num horário ocupado pode entrar na lista de espera.'}
        </Empty>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {groups.map((g) => {
            const freed = g.entries.some((e) => e.status === 'NOTIFIED');
            return (
              <section key={g.key} className={`card overflow-hidden ${freed ? 'ring-2 ring-amber-300' : ''}`}>
                <header className={`flex items-center justify-between gap-3 px-4 py-3 ${freed ? 'bg-amber-100' : 'bg-sand'}`}>
                  <div>
                    <p className="font-display font-bold">
                      {g.court.name} · {g.start}–{g.end}
                    </p>
                    <p className="text-xs text-muted">{dayLabel(g.date)}</p>
                  </div>
                  {freed && <Badge tone="yellow">Horário liberou</Badge>}
                </header>
                <ol className="divide-y divide-line/60">
                  {g.entries.map((e) => (
                    <li key={e.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                      <span className="flex size-8 items-center justify-center rounded-full bg-ink font-display text-sm font-bold text-white">{e.position ?? '–'}</span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{e.customerName}</p>
                        <p className="text-xs text-muted">
                          {phoneBR(e.customerPhone)} · entrou {dateTimeBR(e.createdAt)}
                          {e.contactedAt && ` · avisado ${dateTimeBR(e.contactedAt)}`}
                        </p>
                      </div>
                      {view !== 'open' && <Badge tone={TONE[e.status]}>{WAITLIST_STATUS[e.status]}</Badge>}
                      {view === 'open' && (
                        <div className="flex flex-wrap gap-1.5">
                          {e.status === 'NOTIFIED' && (
                            <a
                              className="btn-brand btn-sm"
                              href={whatsappUrl(e.customerPhone, waitlistMessage(e, arena.name))}
                              target="_blank"
                              rel="noreferrer"
                              onClick={() => !e.contactedAt && act(e, { contacted: true })}
                            >
                              <MessageCircle className="size-3.5" /> Avisar
                            </a>
                          )}
                          {e.status === 'NOTIFIED' && !e.contactedAt && (
                            <button type="button" className="btn-ghost btn-sm" onClick={() => act(e, { contacted: true }, 'Marcado como avisado')}>
                              <Check className="size-3.5" /> Já avisei
                            </button>
                          )}
                          <AsyncButton
                            className="btn-ghost btn-sm text-red-700"
                            confirm={`Tirar ${e.customerName} da lista de espera?`}
                            onClick={() => act(e, { status: 'CANCELLED' }, 'Removido da lista')}
                          >
                            <X className="size-3.5" /> Tirar
                          </AsyncButton>
                        </div>
                      )}
                    </li>
                  ))}
                </ol>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
