import { useEffect, useState } from 'react';
import { NavLink, Navigate, Outlet, useNavigate } from 'react-router-dom';
import { LayoutGrid, Building2, LogOut } from 'lucide-react';
import { tokens } from '../../lib/api.js';
import { applyArenaTheme } from '../../lib/context.jsx';

// Identidade da plataforma (não usa as cores de nenhuma arena)
export const PLATFORM_THEME = { name: 'Plataforma · Arenas', primaryColor: '#24507A', secondaryColor: '#E9A23B', accentColor: '#9CC7E8' };

export default function MasterLayout() {
  const navigate = useNavigate();
  const [authed, setAuthed] = useState(Boolean(tokens.platform));
  useEffect(() => {
    applyArenaTheme(PLATFORM_THEME);
    const onExpired = (e) => {
      if (e.detail === 'platform') {
        setAuthed(false);
        navigate('/master/login', { replace: true });
      }
    };
    window.addEventListener('auth:expired', onExpired);
    return () => window.removeEventListener('auth:expired', onExpired);
  }, [navigate]);
  if (!authed) return <Navigate to="/master/login" replace />;

  const link = ({ isActive }) => `flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-semibold ${isActive ? 'bg-white text-ink' : 'text-white/75 hover:text-white'}`;
  return (
    <div className="min-h-dvh">
      <header className="bg-ink text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-4 px-4">
          <span className="font-display text-base font-extrabold">
            Plataforma <span className="font-sans font-normal text-white/60">· painel master</span>
          </span>
          <nav className="ml-6 flex gap-1" aria-label="Painel master">
            <NavLink to="/master" end className={link}>
              <LayoutGrid className="size-4" /> Visão geral
            </NavLink>
            <NavLink to="/master/arenas" className={link}>
              <Building2 className="size-4" /> Arenas
            </NavLink>
          </nav>
          <button
            type="button"
            className="ml-auto flex items-center gap-2 text-sm text-white/70 hover:text-white"
            onClick={() => {
              tokens.platform = null;
              navigate('/master/login', { replace: true });
            }}
          >
            <LogOut className="size-4" /> Sair
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4 py-8">
        <Outlet />
      </main>
    </div>
  );
}
