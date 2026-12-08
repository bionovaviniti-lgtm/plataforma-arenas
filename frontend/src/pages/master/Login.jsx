import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { platformApi, tokens, errorMessage } from '../../lib/api.js';
import { applyArenaTheme } from '../../lib/context.jsx';
import { Field, Input } from '../../components/ui.jsx';
import { PLATFORM_THEME } from './MasterLayout.jsx';

export default function MasterLogin() {
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => applyArenaTheme(PLATFORM_THEME), []);
  if (tokens.platform) return <Navigate to="/master" replace />;

  return (
    <main className="court-lines flex min-h-dvh items-center justify-center bg-ink p-4">
      <form
        className="card w-full max-w-sm p-6"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const { data } = await platformApi.post('/auth/login', form);
            if (data.user.role !== 'SUPERADMIN') {
              setError('Este acesso é só para o dono da plataforma. Usuários de arena entram pelo endereço da própria arena.');
              return;
            }
            tokens.platform = data.token;
            navigate('/master', { replace: true });
          } catch (err) {
            setError(errorMessage(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <h1 className="h-display text-2xl">Painel master</h1>
        <p className="mt-1 mb-6 text-sm text-muted">Gestão das arenas, planos e suporte.</p>
        <div className="grid gap-4">
          <Field label="E-mail">
            <Input type="email" autoComplete="username" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
          </Field>
          <Field label="Senha">
            <Input type="password" autoComplete="current-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} required />
          </Field>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary min-h-11" disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Entrar
          </button>
        </div>
      </form>
    </main>
  );
}
