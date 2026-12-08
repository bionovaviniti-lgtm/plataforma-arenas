// Contextos globais: arena (identidade e cores), sessão do painel e avisos (toasts).
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api, arenaSlug, publicApi, tokens, errorMessage } from './api.js';

// ---------------------------------------------------------------------------
// Arena
// ---------------------------------------------------------------------------
const ArenaContext = createContext(null);

export function applyArenaTheme(arena) {
  if (!arena) return;
  const root = document.documentElement.style;
  root.setProperty('--arena-primary', arena.primaryColor || '#2B7769');
  root.setProperty('--arena-secondary', arena.secondaryColor || '#DC6C2B');
  root.setProperty('--arena-accent', arena.accentColor || '#DED47E');
  root.setProperty('--arena-ink', darken(arena.primaryColor || '#2B7769', 0.55));
  document.title = arena.name;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', darken(arena.primaryColor || '#2B7769', 0.55));
}

// escurece a cor principal para os fundos escuros (contraste garantido para texto branco)
export function darken(hex, amount) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c) => Math.max(0, Math.round(c * (1 - amount)));
  const r = f((n >> 16) & 255);
  const g = f((n >> 8) & 255);
  const b = f(n & 255);
  return `#${[r, g, b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
}

export function ArenaProvider({ children }) {
  const [state, setState] = useState({ loading: Boolean(arenaSlug), arena: null, error: null });
  const load = useCallback(async () => {
    if (!arenaSlug) return setState({ loading: false, arena: null, error: null });
    try {
      const { data } = await publicApi.get('/public/arena');
      applyArenaTheme(data);
      setState({ loading: false, arena: data, error: null });
    } catch (err) {
      setState({ loading: false, arena: null, error: errorMessage(err, 'Arena não encontrada.') });
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  return <ArenaContext.Provider value={{ ...state, reload: load, slug: arenaSlug }}>{children}</ArenaContext.Provider>;
}

export const useArena = () => useContext(ArenaContext);

// ---------------------------------------------------------------------------
// Sessão do painel da arena
// ---------------------------------------------------------------------------
const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [state, setState] = useState({ loading: Boolean(tokens.arena), user: null, arena: null });

  const refresh = useCallback(async () => {
    if (!tokens.arena) return setState({ loading: false, user: null, arena: null });
    try {
      const { data } = await api.get('/auth/me');
      applyArenaTheme(data.arena);
      setState({ loading: false, user: data.user, arena: data.arena });
    } catch {
      setState({ loading: false, user: null, arena: null });
    }
  }, []);

  useEffect(() => {
    refresh();
    const onExpired = (e) => e.detail === 'arena' && setState({ loading: false, user: null, arena: null });
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [refresh]);

  const login = async (email, password) => {
    const { data } = await api.post('/auth/login', { email, password });
    tokens.arena = data.token;
    await refresh();
  };
  const logout = () => {
    tokens.arena = null;
    setState({ loading: false, user: null, arena: null });
  };
  const can = useCallback((...roles) => Boolean(state.user && roles.flat().includes(state.user.role)), [state.user]);
  const hasModule = useCallback((m) => Boolean(state.arena?.modules?.[m]), [state.arena]);
  const value = useMemo(() => ({ ...state, login, logout, refresh, can, hasModule }), [state, refresh, can, hasModule]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export const useAuth = () => useContext(AuthContext);

// ---------------------------------------------------------------------------
// Avisos
// ---------------------------------------------------------------------------
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const push = useCallback((message, type = 'success') => {
    const id = Math.random();
    setItems((list) => [...list, { id, message, type }]);
    setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), type === 'error' ? 6000 : 3500);
  }, []);
  const toast = useMemo(
    () => ({ success: (m) => push(m, 'success'), error: (m) => push(m, 'error'), fromError: (e, f) => push(errorMessage(e, f), 'error') }),
    [push]
  );
  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[100] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {items.map((t) => (
          <div
            key={t.id}
            role={t.type === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto max-w-md rounded-xl px-4 py-3 text-sm font-semibold shadow-lg ${
              t.type === 'error' ? 'bg-red-700 text-white' : 'bg-ink text-white'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);

// ---------------------------------------------------------------------------
// Carregamento de dados
// ---------------------------------------------------------------------------
export function useLoad(fn, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  // reload({ silent: true }) atualiza em segundo plano (polling) sem piscar a tela nem apagar os dados em caso de falha
  const run = useCallback(async (opts) => {
    const silent = opts?.silent === true;
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await fn();
      setState({ loading: false, data, error: null });
    } catch (err) {
      if (silent) return;
      setState({ loading: false, data: null, error: errorMessage(err) });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    run();
  }, [run]);
  return { ...state, reload: run, setData: (d) => setState((s) => ({ ...s, data: typeof d === 'function' ? d(s.data) : d })) };
}
