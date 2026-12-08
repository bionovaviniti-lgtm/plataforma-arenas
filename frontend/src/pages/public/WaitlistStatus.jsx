import { Link, useLocation, useParams } from 'react-router-dom';
import { Hourglass, PartyPopper, CheckCircle2, XCircle } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { dayLabel } from '../../lib/format.js';
import { Spinner, ErrorBox, AsyncButton } from '../../components/ui.jsx';

const VIEW = {
  WAITING: { icon: Hourglass, title: 'Você está na lista de espera', text: 'Se a reserva desse horário for cancelada, você é avisado aqui e a arena chama no WhatsApp.' },
  NOTIFIED: { icon: PartyPopper, title: 'O horário liberou!', text: 'Corra para reservar: quem reservar primeiro fica com o horário.' },
  BOOKED: { icon: CheckCircle2, title: 'Você reservou esse horário', text: 'Você saiu da lista de espera. Bom jogo!' },
  CANCELLED: { icon: XCircle, title: 'Você saiu da lista de espera', text: 'Se quiser, entre de novo pela página de reservas.' },
  EXPIRED: { icon: XCircle, title: 'Esse horário já passou', text: 'Que tal procurar outro horário?' },
};

export default function WaitlistStatus() {
  const { code } = useParams();
  const { state } = useLocation();
  const toast = useToast();
  const e = useLoad(() => publicApi.get(`/public/bookings/waitlist/${code}`).then((r) => r.data), [code]);
  if (e.loading) return <Spinner />;
  if (e.error)
    return (
      <div className="mx-auto max-w-xl p-4 py-10">
        <ErrorBox message={e.error} onRetry={e.reload} />
      </div>
    );
  const d = e.data;
  const v = VIEW[d.status];
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="card overflow-hidden">
        <div className={`court-lines p-6 ${d.status === 'NOTIFIED' ? 'bg-brand-2 text-ink' : 'bg-ink text-white'}`}>
          <v.icon className={`size-7 ${d.status === 'NOTIFIED' ? '' : 'text-brand-2'}`} aria-hidden="true" />
          <h1 className="h-display mt-3 text-2xl">{state?.justJoined ? 'Pronto, você entrou na fila' : v.title}</h1>
          <p className={`mt-1 ${d.status === 'NOTIFIED' ? 'text-ink/80' : 'text-white/70'}`}>{v.text}</p>
        </div>
        <dl className="grid grid-cols-2 gap-4 p-6 text-sm">
          <div>
            <dt className="text-muted">Quadra</dt>
            <dd className="font-semibold">{d.court}</dd>
          </div>
          <div>
            <dt className="text-muted">Horário</dt>
            <dd className="font-semibold">
              {dayLabel(d.date)} · {d.start}–{d.end}
            </dd>
          </div>
          {d.position && (
            <div>
              <dt className="text-muted">Sua posição</dt>
              <dd className="font-display text-2xl font-bold">{d.position}º</dd>
            </div>
          )}
          <div>
            <dt className="text-muted">Código</dt>
            <dd className="font-display text-lg font-bold tracking-wider">{d.code}</dd>
          </div>
        </dl>
        <div className="flex flex-wrap gap-2 border-t border-line p-4">
          {['WAITING', 'NOTIFIED'].includes(d.status) && (
            <AsyncButton
              className="btn-ghost text-red-700"
              confirm="Sair da lista de espera?"
              onClick={async () => {
                try {
                  await publicApi.post(`/public/bookings/waitlist/${d.code}/cancel`);
                  e.reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Sair da lista
            </AsyncButton>
          )}
          <Link to={`/reservar?data=${d.date}`} className={`${d.status === 'NOTIFIED' ? 'btn-brand' : 'btn-primary'} ml-auto`}>
            {d.status === 'NOTIFIED' ? 'Reservar agora' : 'Ver horários'}
          </Link>
        </div>
      </div>
      <p className="mt-4 text-center text-xs text-muted">Guarde este link para acompanhar sua posição.</p>
    </div>
  );
}
