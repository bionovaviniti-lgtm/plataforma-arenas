import { useEffect } from 'react';
import { Link, useParams } from 'react-router-dom';
import { publicApi } from '../../lib/api.js';
import { useLoad } from '../../lib/context.jsx';
import { money, ORDER_STATUS } from '../../lib/format.js';
import { Spinner, ErrorBox } from '../../components/ui.jsx';

const STEPS = ['RECEIVED', 'PREPARING', 'READY', 'DELIVERED'];
const TEXT = {
  RECEIVED: 'O bar recebeu seu pedido.',
  PREPARING: 'Seu pedido está sendo preparado.',
  READY: 'Pronto! Já vai até você.',
  DELIVERED: 'Pedido entregue. Bom jogo!',
  CANCELLED: 'Este pedido foi cancelado. Fale com o balcão se tiver dúvida.',
};

export default function OrderStatus() {
  const { code } = useParams();
  const o = useLoad(() => publicApi.get(`/public/menu/orders/${code}`).then((r) => r.data), [code]);
  const done = o.data && ['DELIVERED', 'CANCELLED'].includes(o.data.status);
  useEffect(() => {
    if (done) return undefined;
    const t = setInterval(() => document.visibilityState === 'visible' && o.reload({ silent: true }), 8000);
    return () => clearInterval(t);
  }, [o, done]);

  if (o.loading && !o.data) return <Spinner />;
  if (o.error && !o.data)
    return (
      <div className="mx-auto max-w-xl p-4 py-10">
        <ErrorBox message={o.error} onRetry={o.reload} />
      </div>
    );
  const d = o.data;
  const idx = STEPS.indexOf(d.status);
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <div className="card overflow-hidden">
        <div className="court-lines bg-ink p-6 text-white">
          <p className="text-sm text-white/60">Pedido · {d.location}</p>
          <p className="h-display text-5xl">#{d.number}</p>
          <p className="mt-2 text-lg" aria-live="polite">
            {TEXT[d.status]}
          </p>
        </div>
        {d.status !== 'CANCELLED' && (
          <ol className="grid grid-cols-4 gap-1 px-6 pt-6" aria-label="Andamento">
            {STEPS.map((s, i) => (
              <li key={s} className="text-center">
                <div className={`h-2 rounded-full ${i <= idx ? 'bg-brand-2' : 'bg-sand-2'}`} />
                <p className={`mt-2 text-xs ${i === idx ? 'font-bold text-ink' : 'text-muted'}`}>{ORDER_STATUS[s]}</p>
              </li>
            ))}
          </ol>
        )}
        <ul className="divide-y divide-line/60 p-6 pt-4 text-sm">
          {d.items.map((i, k) => (
            <li key={k} className="flex justify-between gap-3 py-2">
              <span>
                <strong>{i.quantity}×</strong> {i.name}
              </span>
              <span className="tabular-nums">{money(i.unitPriceCents * i.quantity)}</span>
            </li>
          ))}
          <li className="flex justify-between py-2 font-display font-bold">
            <span>Total</span>
            <span className="tabular-nums">{money(d.totalCents)}</span>
          </li>
        </ul>
      </div>
      <Link to={`/cardapio?local=${encodeURIComponent(d.location)}`} className="btn-ghost mt-4 w-full">
        Pedir mais
      </Link>
    </div>
  );
}
