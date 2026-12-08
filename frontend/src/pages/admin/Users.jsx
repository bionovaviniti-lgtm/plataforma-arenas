import { useState } from 'react';
import { Plus } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { ROLES, dateTimeBR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Modal, Field, Input, Select, Checkbox, AsyncButton, Badge } from '../../components/ui.jsx';

const ARENA_ROLES = ['ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR', 'ATTENDANT'];
const HELP = {
  ADMIN: 'Tudo, inclusive usuários, quadras, cardápio e identidade.',
  ORGANIZER: 'Torneios completos; vê agenda e pedidos.',
  RESULTS_OPERATOR: 'Lança e corrige placares.',
  ATTENDANT: 'Agenda de quadras e pedidos do bar.',
};

export default function Users() {
  const toast = useToast();
  const { user: me } = useAuth();
  const { data, loading, error, reload } = useLoad(() => api.get('/admin/users').then((r) => r.data), []);
  const [form, setForm] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  return (
    <>
      <PageHeader
        title="Usuários do painel"
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm({ name: '', email: '', password: '', role: 'ATTENDANT', active: true })}>
            <Plus className="size-4" /> Novo usuário
          </button>
        }
      />
      <div className="card overflow-x-auto">
        <table className="table-base">
          <thead>
            <tr>
              <th>Nome</th>
              <th>Perfil</th>
              <th>Último acesso</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {data.map((u) => (
              <tr key={u.id}>
                <td>
                  <p className="font-semibold">{u.name}</p>
                  <p className="text-xs text-muted">{u.email}</p>
                </td>
                <td>
                  {ROLES[u.role]} {!u.active && <Badge>Inativo</Badge>}
                </td>
                <td className="text-xs text-muted">{u.lastLoginAt ? dateTimeBR(u.lastLoginAt) : 'Nunca'}</td>
                <td className="text-right">
                  <button type="button" className="btn-ghost btn-sm" onClick={() => setForm({ ...u, password: '' })}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? 'Editar usuário' : 'Novo usuário'}
        size="sm"
        footer={
          <AsyncButton
            disabled={!form?.name || !form?.email || (!form?.id && form?.password.length < 8)}
            onClick={async () => {
              try {
                if (form.id) {
                  const body = { name: form.name, role: form.role, active: form.active };
                  if (form.password) body.password = form.password;
                  await api.put(`/admin/users/${form.id}`, body);
                } else {
                  await api.post('/admin/users', { name: form.name, email: form.email, password: form.password, role: form.role });
                }
                toast.success('Usuário salvo');
                setForm(null);
                reload();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Salvar
          </AsyncButton>
        }
      >
        {form && (
          <div className="grid gap-4">
            <Field label="Nome">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="E-mail">
              <Input type="email" disabled={Boolean(form.id)} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
            </Field>
            <Field label={form.id ? 'Nova senha (opcional)' : 'Senha'} hint="Pelo menos 8 caracteres">
              <Input type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
            </Field>
            <Field label="Perfil" hint={HELP[form.role]}>
              <Select value={form.role} disabled={form.id === me.id} onChange={(e) => setForm({ ...form, role: e.target.value })}>
                {ARENA_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLES[r]}
                  </option>
                ))}
              </Select>
            </Field>
            {form.id && form.id !== me.id && <Checkbox label="Usuário ativo" checked={form.active} onChange={(v) => setForm({ ...form, active: v })} />}
          </div>
        )}
      </Modal>
    </>
  );
}
