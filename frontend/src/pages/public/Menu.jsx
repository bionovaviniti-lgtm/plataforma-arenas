import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Minus, Plus, ShoppingBag } from 'lucide-react';
import { publicApi, assetUrl, arenaSlug } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { money } from '../../lib/format.js';
import { Spinner, ErrorBox, Empty, Modal, Field, Input, Textarea, AsyncButton } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

const ORDERS = `orders:${arenaSlug}`;

function Stepper({ value, onChange, label }) {
  return (
    <div className="flex items-center gap-1 rounded-full bg-sand p-1">
      <button type="button" className="flex size-8 items-center justify-center rounded-full bg-white" onClick={() => onChange(value - 1)} aria-label={`Tirar ${label}`}>
        <Minus className="size-4" />
      </button>
      <span className="w-6 text-center font-display font-bold tabular-nums" aria-live="polite">
        {value}
      </span>
      <button type="button" className="flex size-8 items-center justify-center rounded-full bg-ink text-white" onClick={() => onChange(value + 1)} aria-label={`Adicionar ${label}`}>
        <Plus className="size-4" />
      </button>
    </div>
  );
}

export default function Menu() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const menu = useLoad(() => publicApi.get('/public/menu').then((r) => r.data), []);
  const [cart, setCart] = useState({});
  const [checkout, setCheckout] = useState(null);
  const location = params.get('local') || '';

  const items = (menu.data?.categories || []).flatMap((c) => c.items);
  const lines = items.filter((i) => cart[i.id] > 0);
  const total = lines.reduce((s, i) => s + i.priceCents * cart[i.id], 0);
  const count = lines.reduce((s, i) => s + cart[i.id], 0);
  const setQty = (id, q) => setCart({ ...cart, [id]: Math.max(0, Math.min(50, q)) });
  let lastOrder = null;
  try {
    lastOrder = JSON.parse(localStorage.getItem(ORDERS) || 'null');
  } catch {
    lastOrder = null;
  }

  return (
    <>
      <PortalHero title="Cardápio" subtitle={location ? `Pedido para ${location}. Escolha os itens e a gente leva até você.` : 'Escolha os itens e faça o pedido pelo celular.'}>
        {menu.data?.categories.length > 1 && (
          <nav className="-mx-4 mt-6 flex gap-2 overflow-x-auto px-4" aria-label="Categorias do cardápio">
            {menu.data.categories.map((c) => (
              <a key={c.id} href={`#cat-${c.id}`} className="shrink-0 rounded-full bg-white/10 px-4 py-2 text-sm font-semibold text-white/80 hover:bg-white/20">
                {c.name}
              </a>
            ))}
          </nav>
        )}
      </PortalHero>
      <div className="mx-auto max-w-3xl px-4 py-6">
        {lastOrder && (
          <button type="button" onClick={() => navigate(`/pedido/${lastOrder.code}`)} className="mb-6 w-full rounded-2xl bg-white p-3 text-left text-sm ring-1 ring-line hover:ring-brand">
            Acompanhar o pedido <strong>#{lastOrder.number}</strong>
          </button>
        )}
        {menu.loading ? (
          <Spinner />
        ) : menu.error ? (
          <ErrorBox message={menu.error} onRetry={menu.reload} />
        ) : menu.data.categories.length === 0 ? (
          <Empty title="Cardápio indisponível no momento" />
        ) : (
          menu.data.categories.map((c) => (
            <section key={c.id} id={`cat-${c.id}`} className="mb-8 scroll-mt-20">
              <h2 className="h-display mb-3 text-xl">{c.name}</h2>
              <ul className="card divide-y divide-line/60">
                {c.items.map((i) => (
                  <li key={i.id} className="flex gap-3 p-3">
                    {i.imageUrl && <img src={assetUrl(i.imageUrl)} alt="" className="size-20 shrink-0 rounded-xl object-cover" loading="lazy" />}
                    <div className="flex min-w-0 flex-1 flex-col">
                      <p className="font-semibold">{i.name}</p>
                      {i.description && <p className="line-clamp-2 text-sm text-muted">{i.description}</p>}
                      <div className="mt-auto flex items-center justify-between gap-2 pt-2">
                        <span className="font-display font-bold tabular-nums">{money(i.priceCents)}</span>
                        {menu.data.ordersEnabled &&
                          (cart[i.id] ? (
                            <Stepper value={cart[i.id]} onChange={(q) => setQty(i.id, q)} label={i.name} />
                          ) : (
                            <button type="button" className="btn-ghost btn-sm" onClick={() => setQty(i.id, 1)}>
                              <Plus className="size-4" /> Adicionar
                            </button>
                          ))}
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}
        {menu.data && !menu.data.ordersEnabled && <p className="text-center text-sm text-muted">Pedidos pelo celular estão pausados. Peça no balcão.</p>}
      </div>

      {count > 0 && (
        <div className="fixed inset-x-0 bottom-16 z-20 px-4 md:bottom-4">
          <button
            type="button"
            onClick={() => setCheckout({ customerName: '', customerPhone: '', location, notes: '' })}
            className="mx-auto flex w-full max-w-xl items-center gap-3 rounded-2xl bg-ink p-4 text-white shadow-2xl"
          >
            <ShoppingBag className="size-5 text-brand-2" />
            <span className="flex-1 text-left font-semibold">
              {count} {count === 1 ? 'item' : 'itens'} · {money(total)}
            </span>
            <span className="rounded-xl bg-brand-2 px-4 py-2 text-sm font-semibold text-ink">Ver pedido</span>
          </button>
        </div>
      )}

      <Modal
        open={Boolean(checkout)}
        onClose={() => setCheckout(null)}
        title="Seu pedido"
        footer={
          <AsyncButton
            className="btn-brand w-full"
            disabled={!checkout?.customerName || !checkout?.location || !count}
            onClick={async () => {
              try {
                const { data } = await publicApi.post('/public/menu/orders', {
                  customerName: checkout.customerName, location: checkout.location,
                  ...(checkout.customerPhone ? { customerPhone: checkout.customerPhone } : {}),
                  ...(checkout.notes ? { notes: checkout.notes } : {}),
                  items: lines.map((i) => ({ menuItemId: i.id, quantity: cart[i.id] })),
                });
                try {
                  localStorage.setItem(ORDERS, JSON.stringify({ code: data.code, number: data.number }));
                } catch {
                  /* sem armazenamento */
                }
                navigate(`/pedido/${data.code}`);
              } catch (err) {
                toast.fromError(err);
                menu.reload();
              }
            }}
          >
            Enviar pedido · {money(total)}
          </AsyncButton>
        }
      >
        {checkout && (
          <div className="grid gap-4">
            <ul className="divide-y divide-line/60 rounded-xl bg-sand px-3">
              {lines.map((i) => (
                <li key={i.id} className="flex items-center gap-3 py-2 text-sm">
                  <span className="flex-1">{i.name}</span>
                  <Stepper value={cart[i.id]} onChange={(q) => setQty(i.id, q)} label={i.name} />
                  <span className="w-20 text-right tabular-nums">{money(i.priceCents * cart[i.id])}</span>
                </li>
              ))}
            </ul>
            <Field label="Seu nome">
              <Input autoComplete="given-name" value={checkout.customerName} onChange={(e) => setCheckout({ ...checkout, customerName: e.target.value })} />
            </Field>
            <Field label="Mesa ou quadra">
              <Input value={checkout.location} onChange={(e) => setCheckout({ ...checkout, location: e.target.value })} placeholder="Ex.: Mesa 4, Quadra 2" />
            </Field>
            <Field label="Observação (opcional)">
              <Textarea rows={2} value={checkout.notes} onChange={(e) => setCheckout({ ...checkout, notes: e.target.value })} placeholder="Ex.: sem gelo" />
            </Field>
            <p className="text-xs text-muted">O pagamento é feito na arena (Pix, cartão ou dinheiro).</p>
          </div>
        )}
      </Modal>
    </>
  );
}
