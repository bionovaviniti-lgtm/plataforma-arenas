import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, LifeBuoy, ExternalLink, Plus } from 'lucide-react';
import { platformApi, assetUrl } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { money, dateBR, dateTimeBR, ARENA_STATUS, SPORTS, ROLES, centsFromInput, inputFromCents } from '../../lib/format.js';
import { Spinner, ErrorBox, Badge, Field, Input, Select, Textarea, Checkbox, AsyncButton, ImageUpload, Modal } from '../../components/ui.jsx';
import { STATUS_TONE } from './Arenas.jsx';

const MODULES = { tournaments: 'Torneios e ranking', bookings: 'Reserva de quadras', menu: 'Cardápio e pedidos' };

/** Abre o painel da arena com um token de suporte (2 h, auditado) */
export async function enterAsSupport(arenaId) {
  const { data } = await platformApi.post(`/platform/arenas/${arenaId}/enter`);
  const target = data.url && import.meta.env.VITE_PLATFORM_DOMAIN
    ? `${data.url}/painel/suporte#token=${encodeURIComponent(data.token)}`
    : `/painel/suporte?arena=${encodeURIComponent(data.arena.slug)}#token=${encodeURIComponent(data.token)}`;
  window.open(target, '_blank', 'noopener');
}

const toForm = (a) => ({
  name: a.name, slug: a.slug, customDomain: a.customDomain || '', city: a.city || '', instagram: a.instagram || '', whatsapp: a.whatsapp || '',
  primaryColor: a.primaryColor, secondaryColor: a.secondaryColor, accentColor: a.accentColor,
  sports: a.sports, modules: { ...a.modules }, status: a.status, plan: a.plan || '',
  monthly: a.monthlyPriceCents == null ? '' : inputFromCents(a.monthlyPriceCents),
  nextDueDate: a.nextDueDate ? a.nextDueDate.slice(0, 10) : '', billingNotes: a.billingNotes || '',
});

export default function ArenaDetail() {
  const { id } = useParams();
  const toast = useToast();
  const arena = useLoad(() => platformApi.get(`/platform/arenas/${id}`).then((r) => r.data), [id]);
  const logs = useLoad(() => platformApi.get(`/platform/audit-logs?arenaId=${id}`).then((r) => r.data), [id]);
  const [form, setForm] = useState(null);
  const [user, setUser] = useState(null);
  if (arena.loading) return <Spinner />;
  if (arena.error) return <ErrorBox message={arena.error} onRetry={arena.reload} />;
  const a = arena.data;
  const f = form || toForm(a);
  const set = (patch) => setForm({ ...f, ...patch });

  const save = async () => {
    try {
      await platformApi.put(`/platform/arenas/${id}`, {
        name: f.name, slug: f.slug, customDomain: f.customDomain, city: f.city, instagram: f.instagram, whatsapp: f.whatsapp,
        primaryColor: f.primaryColor, secondaryColor: f.secondaryColor, accentColor: f.accentColor,
        sports: f.sports, modules: f.modules, status: f.status, plan: f.plan,
        monthlyPriceCents: f.monthly === '' ? null : centsFromInput(f.monthly),
        nextDueDate: f.nextDueDate || null, billingNotes: f.billingNotes,
      });
      toast.success('Arena salva');
      setForm(null);
      arena.reload();
      logs.reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <Link to="/master/arenas" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" /> Arenas
      </Link>
      <div className="mb-6 flex flex-wrap items-center gap-4">
        <div className="flex size-16 items-center justify-center overflow-hidden rounded-2xl p-2" style={{ background: '#16303a' }}>
          {a.logoUrl ? <img src={assetUrl(a.logoUrl)} alt="" className="max-h-full max-w-full object-contain" /> : <span className="font-display font-bold text-white">{a.name[0]}</span>}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="h-display text-2xl">{a.name}</h1>
            <Badge tone={STATUS_TONE[a.status]}>{ARENA_STATUS[a.status]}</Badge>
          </div>
          <p className="text-sm text-muted">
            {a.url || `subdomínio: ${a.slug}`}
            {a.nextDueDate && ` · vence em ${dateBR(a.nextDueDate)}`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a className="btn-ghost" href={a.url || `/?arena=${a.slug}`} target="_blank" rel="noreferrer">
            <ExternalLink className="size-4" /> Abrir portal
          </a>
          <AsyncButton
            onClick={async () => {
              try {
                await enterAsSupport(a.id);
                logs.reload();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            <LifeBuoy className="size-4" /> Entrar como suporte
          </AsyncButton>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="flex flex-col gap-6">
          <section className="card grid gap-4 p-5 sm:grid-cols-2">
            <h2 className="font-display text-base font-bold sm:col-span-2">Identidade e endereço</h2>
            <div className="sm:col-span-2">
              <ImageUpload
                dark
                hint="Versão da logo para fundo escuro (PNG transparente), até 3 MB."
                value={a.logoUrl}
                label="Enviar logo"
                onUpload={async (file) => {
                  const body = new FormData();
                  body.append('file', file);
                  await platformApi.post(`/platform/arenas/${id}/logo`, body);
                  toast.success('Logo atualizada');
                  arena.reload();
                }}
              />
            </div>
            <Field label="Nome">
              <Input value={f.name} onChange={(e) => set({ name: e.target.value })} />
            </Field>
            <Field label="Subdomínio">
              <Input value={f.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} />
            </Field>
            <Field label="Domínio próprio (opcional)" hint="Ex.: torneios.sandwinner.com.br, apontado para o servidor">
              <Input value={f.customDomain} onChange={(e) => set({ customDomain: e.target.value })} />
            </Field>
            <Field label="Cidade">
              <Input value={f.city} onChange={(e) => set({ city: e.target.value })} />
            </Field>
            <Field label="Instagram">
              <Input value={f.instagram} onChange={(e) => set({ instagram: e.target.value })} />
            </Field>
            <Field label="WhatsApp">
              <Input value={f.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} />
            </Field>
            <div className="grid grid-cols-3 gap-3 sm:col-span-2">
              {[
                ['primaryColor', 'Cor principal'],
                ['secondaryColor', 'Destaque'],
                ['accentColor', 'Apoio'],
              ].map(([k, l]) => (
                <Field key={k} label={l}>
                  <input type="color" className="h-10 w-full cursor-pointer rounded-lg border border-line" value={f[k]} onChange={(e) => set({ [k]: e.target.value.toUpperCase() })} aria-label={l} />
                </Field>
              ))}
            </div>
          </section>

          <section className="card grid gap-4 p-5 sm:grid-cols-2">
            <h2 className="font-display text-base font-bold sm:col-span-2">O que a arena usa</h2>
            <fieldset>
              <legend className="label">Módulos</legend>
              <div className="flex flex-col gap-2">
                {Object.entries(MODULES).map(([k, l]) => (
                  <Checkbox key={k} label={l} checked={Boolean(f.modules[k])} onChange={(v) => set({ modules: { ...f.modules, [k]: v } })} />
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend className="label">Esportes</legend>
              <div className="flex flex-col gap-2">
                {Object.entries(SPORTS).map(([k, l]) => (
                  <Checkbox
                    key={k}
                    label={l}
                    checked={f.sports.includes(k)}
                    onChange={(v) => set({ sports: v ? [...f.sports, k] : f.sports.filter((s) => s !== k) })}
                  />
                ))}
              </div>
            </fieldset>
          </section>
        </div>

        <div className="flex flex-col gap-6">
          <section className="card grid gap-4 p-5">
            <h2 className="font-display text-base font-bold">Plano e cobrança</h2>
            <Field label="Situação" hint="Suspensa: o painel e o portal param de funcionar até reativar.">
              <Select value={f.status} onChange={(e) => set({ status: e.target.value })}>
                {Object.entries(ARENA_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Plano">
                <Input value={f.plan} onChange={(e) => set({ plan: e.target.value })} />
              </Field>
              <Field label="Mensalidade (R$)">
                <Input inputMode="decimal" value={f.monthly} onChange={(e) => set({ monthly: e.target.value })} />
              </Field>
            </div>
            <Field label="Próximo vencimento">
              <Input type="date" value={f.nextDueDate} onChange={(e) => set({ nextDueDate: e.target.value })} />
            </Field>
            <Field label="Anotações (só você vê)">
              <Textarea rows={2} value={f.billingNotes} onChange={(e) => set({ billingNotes: e.target.value })} />
            </Field>
            <AsyncButton
              className="btn-ghost"
              onClick={async () => {
                try {
                  await platformApi.post(`/platform/arenas/${id}/payments`, { months: 1 });
                  toast.success('Pagamento registrado: vencimento avançou 1 mês');
                  setForm(null);
                  arena.reload();
                  logs.reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Registrar pagamento do mês{a.monthlyPriceCents != null && ` (${money(a.monthlyPriceCents)})`}
            </AsyncButton>
          </section>

          <section className="card p-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold">Usuários</h2>
              <button type="button" className="btn-ghost btn-sm" onClick={() => setUser({ name: '', email: '', password: '', role: 'ADMIN' })}>
                <Plus className="size-4" /> Usuário
              </button>
            </div>
            <ul className="divide-y divide-line/60 text-sm">
              {a.users.map((u) => (
                <li key={u.id} className="py-2">
                  <p className="font-semibold">
                    {u.name} {!u.active && <Badge>Inativo</Badge>}
                  </p>
                  <p className="text-xs text-muted">
                    {u.email} · {ROLES[u.role]} · {u.lastLoginAt ? `último acesso ${dateTimeBR(u.lastLoginAt)}` : 'nunca entrou'}
                  </p>
                </li>
              ))}
            </ul>
          </section>

          <section className="card p-5">
            <h2 className="mb-3 font-display text-base font-bold">Histórico</h2>
            <ul className="max-h-72 divide-y divide-line/60 overflow-y-auto text-sm">
              {(logs.data || []).slice(0, 50).map((l) => (
                <li key={l.id} className="py-2">
                  <p>{l.summary}</p>
                  <p className="text-xs text-muted">
                    {dateTimeBR(l.createdAt)} · {l.user?.name || 'Sistema'}
                  </p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      {form && (
        <div className="sticky bottom-4 mt-6 flex justify-end gap-2">
          <button type="button" className="btn-ghost shadow-lg" onClick={() => setForm(null)}>
            Descartar
          </button>
          <AsyncButton className="btn-brand shadow-lg" onClick={save}>
            Salvar alterações
          </AsyncButton>
        </div>
      )}

      <Modal
        open={Boolean(user)}
        onClose={() => setUser(null)}
        title="Novo usuário da arena"
        size="sm"
        footer={
          <AsyncButton
            disabled={!user?.name || !user?.email || user?.password.length < 8}
            onClick={async () => {
              try {
                await platformApi.post(`/platform/arenas/${id}/users`, user);
                toast.success('Usuário criado');
                setUser(null);
                arena.reload();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Criar
          </AsyncButton>
        }
      >
        {user && (
          <div className="grid gap-4">
            <Field label="Nome">
              <Input value={user.name} onChange={(e) => setUser({ ...user, name: e.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" value={user.email} onChange={(e) => setUser({ ...user, email: e.target.value })} />
            </Field>
            <Field label="Senha inicial" hint="Pelo menos 8 caracteres">
              <Input value={user.password} onChange={(e) => setUser({ ...user, password: e.target.value })} />
            </Field>
            <Field label="Perfil">
              <Select value={user.role} onChange={(e) => setUser({ ...user, role: e.target.value })}>
                {['ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR', 'ATTENDANT'].map((r) => (
                  <option key={r} value={r}>
                    {ROLES[r]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}
