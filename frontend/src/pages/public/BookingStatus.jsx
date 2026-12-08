import { Link, useLocation, useParams } from 'react-router-dom';
import { CheckCircle2, Clock, XCircle, MessageCircle } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useArena, useLoad, useToast } from '../../lib/context.jsx';
import { money, dayLabel, BOOKING_STATUS } from '../../lib/format.js';
import { Spinner, ErrorBox, AsyncButton } from '../../components/ui.jsx';
import { whatsappLink } from './PortalLayout.jsx';

const ICON = { PENDING: Clock, CONFIRMED: CheckCircle2, CANCELLED: XCircle, NO_SHOW: XCircle, COMPLETED: CheckCircle2 };

export default function BookingStatus() {
  const { code } = useParams();
  const { state } = useLocation();
  const { arena } = useArena();
  const toast = useToast();
  const b = useLoad(() => publicApi.get(`/public/bookings/${code}`).then((r) => r.data), [code]);
  if (b.loading) return <Spinner />;
  if (b.error)
    return (
      <div className="mx-auto max-w-xl p-4 py-10">
        <ErrorBox message={b.error} onRetry={b.reload} />
      </div>
    );
  const d = b.data;
  const Icon = ICON[d.status] || Clock;
  const active = d.status === 'PENDING' || d.status === 'CONFIRMED';
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="card overflow-hidden">
        <div className={`court-lines p-6 text-white ${d.status === 'CANCELLED' ? 'bg-ink/80' : 'bg-ink'}`}>
          <Icon className="size-7 text-brand-2" aria-hidden="true" />
          <h1 className="h-display mt-3 text-2xl">{state?.justCreated ? 'Reserva enviada' : `Reserva ${BOOKING_STATUS[d.status].toLowerCase()}`}</h1>
          <p className="mt-1 text-white/70">
            {d.status === 'PENDING' ? 'A arena vai confirmar em breve. Guarde o código para acompanhar.' : d.status === 'CONFIRMED' ? 'Tudo certo, é só chegar na hora.' : ''}
          </p>
        </div>
        <dl className="grid grid-cols-2 gap-4 p-6 text-sm">
          <div>
            <dt className="text-muted">Quadra</dt>
            <dd className="font-semibold">{d.court}</dd>
          </div>
          <div>
            <dt className="text-muted">Quando</dt>
            <dd className="font-semibold">
              {dayLabel(d.date)} · {d.start}–{d.end}
            </dd>
          </div>
          <div>
            <dt className="text-muted">Valor</dt>
            <dd className="font-semibold">{money(d.priceCents)}</dd>
          </div>
          <div>
            <dt className="text-muted">Código</dt>
            <dd className="font-display text-lg font-bold tracking-wider">{d.code}</dd>
          </div>
          <div className="col-span-2">
            <dt className="text-muted">Em nome de</dt>
            <dd className="font-semibold">
              {d.customerName} · {d.customerPhone}
            </dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2 border-t border-line p-4">
          {arena.whatsapp && (
            <a className="btn-ghost" href={`${whatsappLink(arena.whatsapp)}?text=${encodeURIComponent(`Olá! Fiz a reserva ${d.code} (${d.court}, ${dayLabel(d.date)} ${d.start}).`)}`} target="_blank" rel="noreferrer">
              <MessageCircle className="size-4" /> Falar com a arena
            </a>
          )}
          {active && (
            <AsyncButton
              className="btn-ghost text-red-700"
              confirm="Cancelar esta reserva?"
              onClick={async () => {
                try {
                  await publicApi.post(`/public/bookings/${d.code}/cancel`);
                  toast.success('Reserva cancelada');
                  b.reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Cancelar reserva
            </AsyncButton>
          )}
          <Link to="/reservar" className="btn-primary ml-auto">
            Nova reserva
          </Link>
        </div>
      </div>
    </div>
  );
}
