import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { platformApi } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { money, dateBR, ARENA_STATUS, SPORTS } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Badge, Modal, Field, Input, AsyncButton, Avatar } from '../../components/ui.jsx';

export const STATUS_TONE = { TRIAL: 'blue', ACTIVE: 'green', SUSPENDED: 'red', CANCELLED: 'gray' };
const PLATFORM_DOMAIN = import.meta.env.VITE_PLATFORM_DOMAIN;

export default function Arenas() {
  const toast = useToast();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const list = useLoad(() => platformApi.get('/platform/arenas', { params: { search: search || undefined, status: status || undefined } }).then((r) => r.data), [search, status]);
  const [form, setForm] = useState(null);

  return (
    <>
      <PageHeader
        title="Arenas"
        subtitle="Cada arena tem o próprio subdomínio, logo, cores e usuários."
        actions={
          <button
            type="button"
            className="btn-primary"
            onClick={() => setForm({ name: '', slug: '', city: '', sports: ['BEACH_TENNIS'], plan: 'Completo', monthly: '79,90', admin: { name: '', email: '', password: '' } })}
          >
            <Plus className="size-4" /> Nova arena
          </button>
        }
      />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative w-64">
          <Search className="absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" aria-hidden="true" />
          <input className="input pl-9" placeholder="Buscar por nome ou subdomínio" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar arena" />
        </div>
        <select className="input w-44" value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Situação">
          <option value="">Todas as situações</option>
          {Object.entries(ARENA_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {list.loading ? (
        <Spinner />
      ) : list.error ? (
        <ErrorBox message={list.error} onRetry={list.reload} />
      ) : list.data.length === 0 ? (
        <Empty title="Nenhuma arena encontrada" />
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Arena</th>
                <th>Situação</th>
                <th>Plano</th>
                <th>Vencimento</th>
                <th>Usuários</th>
              </tr>
            </thead>
            <tbody>
              {list.data.map((a) => (
                <tr key={a.id} className="cursor-pointer hover:bg-sand/60" onClick={() => navigate(`/master/arenas/${a.id}`)}>
                  <td>
                    <Link to={`/master/arenas/${a.id}`} className="flex items-center gap-3" onClick={(e) => e.stopPropagation()}>
                      <Avatar name={a.name} src={a.logoUrl} size={36} />
                      <span>
                        <span className="block font-semibold">{a.name}</span>
                        <span className="block text-xs text-muted">{PLATFORM_DOMAIN ? `${a.slug}.${PLATFORM_DOMAIN}` : a.slug}</span>
                      </span>
                    </Link>
                  </td>
                  <td>
                    <Badge tone={STATUS_TONE[a.status]}>{ARENA_STATUS[a.status]}</Badge>
                  </td>
                  <td className="text-sm">
                    {a.plan || '—'}
                    {a.monthlyPriceCents != null && <span className="block text-xs text-muted">{money(a.monthlyPriceCents)}/mês</span>}
                  </td>
                  <td className={a.overdue ? 'font-semibold text-red-700' : ''}>
                    {a.nextDueDate ? dateBR(a.nextDueDate) : '—'}
                    {a.overdue && <span className="block text-xs">vencida</span>}
                  </td>
                  <td className="tabular-nums">{a._count.users}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title="Nova arena"
        size="lg"
        footer={
          <AsyncButton
            disabled={!form?.name || !form?.slug || !form?.admin.email || form?.admin.password.length < 8}
            onClick={async () => {
              const cents = Math.round(Number(String(form.monthly).replace(/\./g, '').replace(',', '.')) * 100);
              try {
                const { data } = await platformApi.post('/platform/arenas', {
                  name: form.name, slug: form.slug, city: form.city, sports: form.sports, plan: form.plan, status: 'TRIAL',
                  monthlyPriceCents: Number.isFinite(cents) ? cents : null, admin: form.admin,
                });
                toast.success('Arena criada. Agora envie a logo e ajuste as cores.');
                navigate(`/master/arenas/${data.id}`);
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Criar arena
          </AsyncButton>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome da arena">
              <Input
                value={form.name}
                onChange={(e) => {
                  const name = e.target.value;
                  const auto = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
                  setForm({ ...form, name, slug: form.slugTouched ? form.slug : auto });
                }}
              />
            </Field>
            <Field label="Subdomínio" hint={PLATFORM_DOMAIN ? `${form.slug || 'arena'}.${PLATFORM_DOMAIN}` : 'Letras minúsculas, números e hífen'}>
              <Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value.toLowerCase(), slugTouched: true })} />
            </Field>
            <Field label="Cidade">
              <Input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} />
            </Field>
            <Field label="Mensalidade (R$)">
              <Input inputMode="decimal" value={form.monthly} onChange={(e) => setForm({ ...form, monthly: e.target.value })} />
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="label">Esportes</legend>
              <div className="flex flex-wrap gap-2">
                {Object.entries(SPORTS).map(([k, v]) => {
                  const on = form.sports.includes(k);
                  return (
                    <button
                      key={k}
                      type="button"
                      aria-pressed={on}
                      onClick={() => setForm({ ...form, sports: on ? form.sports.filter((s) => s !== k) : [...form.sports, k] })}
                      className={`rounded-full border px-3 py-1.5 text-sm ${on ? 'border-ink bg-ink text-white' : 'border-line bg-white'}`}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
            </fieldset>
            <h3 className="font-display text-sm font-bold sm:col-span-2">Administrador da arena</h3>
            <Field label="Nome">
              <Input value={form.admin.name} onChange={(e) => setForm({ ...form, admin: { ...form.admin, name: e.target.value } })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={form.admin.email} onChange={(e) => setForm({ ...form, admin: { ...form.admin, email: e.target.value } })} />
            </Field>
            <Field label="Senha inicial" hint="Pelo menos 8 caracteres. Peça para trocar no primeiro acesso.">
              <Input type="text" value={form.admin.password} onChange={(e) => setForm({ ...form, admin: { ...form.admin, password: e.target.value } })} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}
