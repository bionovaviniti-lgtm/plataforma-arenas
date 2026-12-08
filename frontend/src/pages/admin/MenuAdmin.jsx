import { useState } from 'react';
import { Plus, Pencil } from 'lucide-react';
import { api, assetUrl } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { money, centsFromInput, inputFromCents } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, Checkbox, AsyncButton, ImageUpload, Badge } from '../../components/ui.jsx';
import { uploadImage } from './Athletes.jsx';

export default function MenuAdmin() {
  const toast = useToast();
  const { can } = useAuth();
  const isAdmin = can('ADMIN');
  const { data, loading, error, reload } = useLoad(() => api.get('/admin/menu/categories').then((r) => r.data), []);
  const [cat, setCat] = useState(null);
  const [item, setItem] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const toggle = async (i) => {
    try {
      await api.put(`/admin/menu/items/${i.id}`, { available: !i.available });
      reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PageHeader
        title="Cardápio"
        subtitle={isAdmin ? 'Itens, preços e fotos. Marque como esgotado quando acabar.' : 'Marque itens como esgotados quando acabarem.'}
        actions={
          isAdmin && (
            <>
              <button type="button" className="btn-ghost" onClick={() => setCat({ name: '', order: data.length, active: true })}>
                <Plus className="size-4" /> Categoria
              </button>
              <button type="button" className="btn-primary" disabled={!data.length} onClick={() => setItem({ categoryId: data[0]?.id, name: '', description: '', price: '', imageUrl: '', available: true, order: 0 })}>
                <Plus className="size-4" /> Item
              </button>
            </>
          )
        }
      />
      {data.length === 0 ? (
        <Empty title="Cardápio vazio">Crie uma categoria (ex.: Bebidas) e cadastre os itens.</Empty>
      ) : (
        <div className="flex flex-col gap-6">
          {data.map((c) => (
            <section key={c.id}>
              <div className="mb-2 flex items-center gap-2">
                <h2 className="font-display text-lg font-bold">{c.name}</h2>
                {!c.active && <Badge>Oculta</Badge>}
                {isAdmin && (
                  <button type="button" className="rounded-lg p-1.5 hover:bg-sand-2" onClick={() => setCat(c)} aria-label={`Editar categoria ${c.name}`}>
                    <Pencil className="size-4" />
                  </button>
                )}
              </div>
              {c.items.length === 0 ? (
                <p className="text-sm text-muted">Sem itens.</p>
              ) : (
                <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                  {c.items.map((i) => (
                    <li key={i.id} className={`card flex gap-3 p-3 ${i.available ? '' : 'opacity-60'}`}>
                      <div className="size-16 shrink-0 overflow-hidden rounded-xl bg-sand">
                        {i.imageUrl && <img src={assetUrl(i.imageUrl)} alt="" className="size-full object-cover" />}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold">{i.name}</p>
                        <p className="text-sm tabular-nums text-muted">{money(i.priceCents)}</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                          <button type="button" className={i.available ? 'btn-ghost btn-sm' : 'btn-brand btn-sm'} onClick={() => toggle(i)}>
                            {i.available ? 'Marcar esgotado' : 'Voltou'}
                          </button>
                          {isAdmin && (
                            <button
                              type="button"
                              className="btn-ghost btn-sm"
                              onClick={() => setItem({ ...i, description: i.description || '', imageUrl: i.imageUrl || '', price: inputFromCents(i.priceCents) })}
                            >
                              Editar
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(cat)}
        onClose={() => setCat(null)}
        title={cat?.id ? 'Editar categoria' : 'Nova categoria'}
        size="sm"
        footer={
          <>
            {cat?.id && (
              <AsyncButton
                className="btn-ghost mr-auto text-red-700"
                confirm="Excluir a categoria? Ela precisa estar sem itens."
                onClick={async () => {
                  try {
                    await api.delete(`/admin/menu/categories/${cat.id}`);
                    setCat(null);
                    reload();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                Excluir
              </AsyncButton>
            )}
            <AsyncButton
              disabled={!cat?.name}
              onClick={async () => {
                const body = { name: cat.name, order: Number(cat.order) || 0, active: cat.active };
                try {
                  if (cat.id) await api.put(`/admin/menu/categories/${cat.id}`, body);
                  else await api.post('/admin/menu/categories', body);
                  setCat(null);
                  reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Salvar
            </AsyncButton>
          </>
        }
      >
        {cat && (
          <div className="grid gap-4">
            <Field label="Nome">
              <Input value={cat.name} onChange={(e) => setCat({ ...cat, name: e.target.value })} />
            </Field>
            <Field label="Ordem">
              <Input type="number" value={cat.order} onChange={(e) => setCat({ ...cat, order: e.target.value })} />
            </Field>
            <Checkbox label="Mostrar no cardápio" checked={cat.active} onChange={(v) => setCat({ ...cat, active: v })} />
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(item)}
        onClose={() => setItem(null)}
        title={item?.id ? 'Editar item' : 'Novo item'}
        footer={
          <>
            {item?.id && (
              <AsyncButton
                className="btn-ghost mr-auto text-red-700"
                confirm="Excluir este item? Pedidos antigos continuam com nome e preço."
                onClick={async () => {
                  try {
                    await api.delete(`/admin/menu/items/${item.id}`);
                    setItem(null);
                    reload();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                Excluir
              </AsyncButton>
            )}
            <AsyncButton
              disabled={!item?.name || item?.price === ''}
              onClick={async () => {
                const body = {
                  categoryId: Number(item.categoryId), name: item.name, description: item.description, priceCents: centsFromInput(item.price),
                  imageUrl: item.imageUrl, available: item.available, order: Number(item.order) || 0,
                };
                try {
                  if (item.id) await api.put(`/admin/menu/items/${item.id}`, body);
                  else await api.post('/admin/menu/items', body);
                  setItem(null);
                  reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Salvar item
            </AsyncButton>
          </>
        }
      >
        {item && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <ImageUpload value={item.imageUrl} label="Enviar foto" onUpload={async (f) => setItem({ ...item, imageUrl: await uploadImage(f) })} />
            </div>
            <Field label="Nome" className="sm:col-span-2">
              <Input value={item.name} onChange={(e) => setItem({ ...item, name: e.target.value })} />
            </Field>
            <Field label="Categoria">
              <Select value={item.categoryId} onChange={(e) => setItem({ ...item, categoryId: e.target.value })}>
                {data.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Preço (R$)">
              <Input inputMode="decimal" value={item.price} onChange={(e) => setItem({ ...item, price: e.target.value })} placeholder="9,90" />
            </Field>
            <Field label="Descrição" className="sm:col-span-2">
              <Textarea value={item.description} onChange={(e) => setItem({ ...item, description: e.target.value })} />
            </Field>
            <Checkbox label="Disponível" checked={item.available} onChange={(v) => setItem({ ...item, available: v })} />
          </div>
        )}
      </Modal>
    </>
  );
}
