import { useEffect, useState } from 'react';
import { Plus, Pencil, Search, ListPlus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, Badge, Checkbox, AsyncButton, Avatar, ImageUpload } from '../../components/ui.jsx';

export async function uploadImage(file) {
  const body = new FormData();
  body.append('file', file);
  const { data } = await api.post('/admin/uploads', body);
  return data.url;
}

const blank = { fullName: '', nickname: '', photoUrl: '', birthDate: '', phone: '', email: '', active: true, categoryIds: [] };

export default function Athletes() {
  const toast = useToast();
  const { can } = useAuth();
  const canEdit = can('ADMIN', 'ORGANIZER');
  const [query, setQuery] = useState({ search: '', categoryId: '', page: 1 });
  const [search, setSearch] = useState('');
  useEffect(() => {
    const t = setTimeout(() => setQuery((q) => ({ ...q, search, page: 1 })), 300);
    return () => clearTimeout(t);
  }, [search]);
  const categories = useLoad(() => api.get('/admin/categories').then((r) => r.data), []);
  const list = useLoad(() => {
    const params = new URLSearchParams({ page: query.page, pageSize: 30 });
    if (query.search) params.set('search', query.search);
    if (query.categoryId) params.set('categoryId', query.categoryId);
    return api.get(`/admin/athletes?${params}`).then((r) => r.data);
  }, [query]);
  const [form, setForm] = useState(null);
  const [bulk, setBulk] = useState(null);

  const save = async () => {
    const { id, categories: _c, createdAt, updatedAt, arenaId, ...body } = form;
    body.birthDate = body.birthDate || null;
    try {
      if (id) await api.put(`/admin/athletes/${id}`, body);
      else await api.post('/admin/athletes', body);
      toast.success('Atleta salvo');
      setForm(null);
      list.reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PageHeader
        title="Atletas"
        subtitle="O mesmo atleta participa de várias etapas e temporadas. Atletas com histórico são desativados, nunca apagados."
        actions={
          canEdit && (
            <>
              <button type="button" className="btn-ghost" onClick={() => setBulk({ text: '', categoryIds: [] })}>
                <ListPlus className="size-4" /> Cadastrar em lote
              </button>
              <button type="button" className="btn-primary" onClick={() => setForm({ ...blank })}>
                <Plus className="size-4" /> Novo atleta
              </button>
            </>
          )
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input className="input pl-9" placeholder="Buscar por nome ou apelido" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar atleta" />
        </div>
        <Select value={query.categoryId} onChange={(e) => setQuery({ ...query, categoryId: e.target.value, page: 1 })} aria-label="Filtrar por categoria">
          <option value="">Todas as categorias</option>
          {(categories.data || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>

      {list.loading && !list.data ? (
        <Spinner />
      ) : list.error ? (
        <ErrorBox message={list.error} onRetry={list.reload} />
      ) : list.data.items.length === 0 ? (
        <Empty title="Nenhum atleta encontrado">{query.search ? 'Tente outro nome.' : 'Cadastre os atletas individualmente ou em lote.'}</Empty>
      ) : (
        <>
          <div className="card overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Atleta</th>
                  <th>Categorias</th>
                  <th>Contato</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {list.data.items.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <Avatar name={a.fullName} src={a.photoUrl} />
                        <div>
                          <p className="font-semibold">{a.fullName}</p>
                          <p className="text-xs text-muted">
                            {a.nickname}
                            {!a.active && <Badge tone="gray">Inativo</Badge>}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1">
                        {a.categories.map((c) => (
                          <Badge key={c.id}>{c.name}</Badge>
                        ))}
                      </div>
                    </td>
                    <td className="text-xs text-muted">{[a.phone, a.email].filter(Boolean).join(' · ')}</td>
                    <td className="text-right">
                      {canEdit && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm"
                          onClick={() =>
                            setForm({
                              ...a, nickname: a.nickname || '', photoUrl: a.photoUrl || '', phone: a.phone || '', email: a.email || '',
                              birthDate: a.birthDate?.slice(0, 10) || '', categoryIds: a.categories.map((c) => c.id),
                            })
                          }
                        >
                          <Pencil className="size-3.5" /> Editar
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex items-center justify-between text-sm text-muted">
            <span>{list.data.total} atleta(s)</span>
            <div className="flex gap-2">
              <button type="button" className="btn-ghost btn-sm" disabled={query.page === 1} onClick={() => setQuery({ ...query, page: query.page - 1 })}>
                Anterior
              </button>
              <button type="button" className="btn-ghost btn-sm" disabled={query.page * 30 >= list.data.total} onClick={() => setQuery({ ...query, page: query.page + 1 })}>
                Próxima
              </button>
            </div>
          </div>
        </>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? 'Editar atleta' : 'Novo atleta'}
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={save} disabled={!form?.fullName}>
              Salvar
            </AsyncButton>
          </>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <ImageUpload round value={form.photoUrl} label="Enviar foto" onUpload={async (file) => setForm({ ...form, photoUrl: await uploadImage(file) })} />
            </div>
            <Field label="Nome completo" className="sm:col-span-2">
              <Input value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} />
            </Field>
            <Field label="Apelido (aparece no portal)">
              <Input value={form.nickname} onChange={(e) => setForm({ ...form, nickname: e.target.value })} />
            </Field>
            <Field label="Data de nascimento">
              <Input type="date" value={form.birthDate} onChange={(e) => setForm({ ...form, birthDate: e.target.value })} />
            </Field>
            <Field label="Telefone">
              <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="(45) 99999-0000" />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="label">Categorias</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(categories.data || []).map((c) => (
                  <Checkbox
                    key={c.id}
                    label={c.name}
                    checked={form.categoryIds.includes(c.id)}
                    onChange={(v) => setForm({ ...form, categoryIds: v ? [...form.categoryIds, c.id] : form.categoryIds.filter((x) => x !== c.id) })}
                  />
                ))}
              </div>
            </fieldset>
            <Checkbox label="Atleta ativo" checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />
            <p className="text-xs text-muted sm:col-span-2">Telefone, e-mail e nascimento nunca aparecem no portal público.</p>
          </div>
        )}
      </Modal>

      <Modal
        open={Boolean(bulk)}
        onClose={() => setBulk(null)}
        title="Cadastrar atletas em lote"
        footer={
          <AsyncButton
            disabled={!bulk?.text.trim()}
            onClick={async () => {
              const names = bulk.text.split('\n').map((s) => s.trim()).filter((s) => s.length >= 2);
              try {
                const { data } = await api.post('/admin/athletes/bulk', { names, categoryIds: bulk.categoryIds });
                toast.success(`${data.created.length} atleta(s) cadastrado(s)${data.skipped.length ? `, ${data.skipped.length} já existiam` : ''}`);
                setBulk(null);
                list.reload();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Cadastrar
          </AsyncButton>
        }
      >
        {bulk && (
          <div className="flex flex-col gap-4">
            <Field label="Um nome por linha" hint="Nomes que já existem são ignorados.">
              <Textarea rows={10} value={bulk.text} onChange={(e) => setBulk({ ...bulk, text: e.target.value })} placeholder={'Ana Souza\nBruno Lima\nCarla Dias'} />
            </Field>
            <fieldset>
              <legend className="label">Ligar às categorias</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {(categories.data || []).map((c) => (
                  <Checkbox
                    key={c.id}
                    label={c.name}
                    checked={bulk.categoryIds.includes(c.id)}
                    onChange={(v) => setBulk({ ...bulk, categoryIds: v ? [...bulk.categoryIds, c.id] : bulk.categoryIds.filter((x) => x !== c.id) })}
                  />
                ))}
              </div>
            </fieldset>
          </div>
        )}
      </Modal>
    </>
  );
}
