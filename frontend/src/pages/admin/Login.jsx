import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { Loader2 } from 'lucide-react';
import { useAuth, applyArenaTheme } from '../../lib/context.jsx';
import { publicApi, errorMessage, assetUrl } from '../../lib/api.js';
import { Field, Input } from '../../components/ui.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [arena, setArena] = useState(null);
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    publicApi.get('/public/arena').then(({ data }) => {
      setArena(data);
      applyArenaTheme(data);
    }).catch(() => {});
  }, []);

  if (user) return <Navigate to={location.state?.from || '/painel'} replace />;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await login(form.email, form.password);
      navigate(location.state?.from || '/painel', { replace: true });
    } catch (err) {
      setError(errorMessage(err, 'Não foi possível entrar.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="court-lines grid min-h-dvh place-items-center bg-ink px-4 py-10">
      <div className="w-full max-w-sm">
        <div className="mb-6 flex justify-center">
          {arena?.logoUrl ? (
            <img src={assetUrl(arena.logoUrl)} alt={arena.name} className="h-14 max-w-64 object-contain" />
          ) : (
            <p className="h-display text-2xl text-white">{arena?.name || 'Painel da arena'}</p>
          )}
        </div>
      <form onSubmit={submit} className="w-full rounded-lg border border-line bg-white p-7 shadow-xl">
        <h1 className="mb-1 text-center font-display text-lg font-bold">Entrar no painel</h1>
        <p className="mb-6 text-center text-sm text-muted">Use o e-mail e a senha cadastrados pela arena.</p>
        <div className="flex flex-col gap-4">
          <Field label="E-mail">
            <Input type="email" autoComplete="username" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Senha">
            <Input type="password" autoComplete="current-password" required value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </Field>
          {error && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm font-semibold text-red-800" role="alert">
              {error}
            </p>
          )}
          <button type="submit" className="btn-primary w-full" disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" />} Entrar
          </button>
        </div>
      </form>
      </div>
    </main>
  );
}
