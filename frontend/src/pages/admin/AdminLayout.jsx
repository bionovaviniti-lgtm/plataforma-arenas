import { useState } from 'react';
import { Link, NavLink, Navigate, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutGrid, Trophy, Layers, Tags, Users, BarChart3, Calculator, Image, CalendarDays, ClipboardList,
  Square, ShoppingBag, UtensilsCrossed, QrCode, Settings, UserCog, History, LogOut, Menu as MenuIcon, X, ExternalLink, LifeBuoy,
  Wallet, Hourglass, Handshake,
} from 'lucide-react';
import { useAuth } from '../../lib/context.jsx';
import { assetUrl } from '../../lib/api.js';
import { ROLES } from '../../lib/format.js';
import { Spinner } from '../../components/ui.jsx';

const TOURNAMENT_VIEW = ['ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR'];
const MANAGERS = ['ADMIN', 'ORGANIZER'];
const ATTENDANTS = ['ADMIN', 'ORGANIZER', 'ATTENDANT'];

const SECTIONS = [
  { items: [{ to: '/painel', label: 'Visão geral', icon: LayoutGrid, end: true }] },
  {
    title: 'Torneios', module: 'tournaments',
    items: [
      { to: '/painel/etapas', label: 'Etapas', icon: Trophy, roles: TOURNAMENT_VIEW },
      { to: '/painel/circuitos', label: 'Circuitos', icon: Layers, roles: MANAGERS },
      { to: '/painel/categorias', label: 'Categorias', icon: Tags, roles: MANAGERS },
      { to: '/painel/atletas', label: 'Atletas', icon: Users, roles: TOURNAMENT_VIEW },
      { to: '/painel/ranking', label: 'Ranking', icon: BarChart3, roles: TOURNAMENT_VIEW },
      { to: '/painel/pontuacao', label: 'Pontuação', icon: Calculator, roles: MANAGERS },
      { to: '/painel/posts', label: 'Posts para Instagram', icon: Image, roles: MANAGERS },
    ],
  },
  {
    title: 'Quadras', module: 'bookings',
    items: [
      { to: '/painel/agenda', label: 'Agenda do dia', icon: CalendarDays, roles: ATTENDANTS },
      { to: '/painel/reservas', label: 'Reservas', icon: ClipboardList, roles: ATTENDANTS },
      { to: '/painel/lista-de-espera', label: 'Lista de espera', icon: Hourglass, roles: ATTENDANTS },
      { to: '/painel/quadras', label: 'Quadras e horários', icon: Square, roles: ['ADMIN'] },
    ],
  },
  {
    title: 'Bar e cardápio', module: 'menu',
    items: [
      { to: '/painel/pedidos', label: 'Pedidos', icon: ShoppingBag, roles: [...ATTENDANTS, 'RESULTS_OPERATOR'] },
      { to: '/painel/cardapio', label: 'Cardápio', icon: UtensilsCrossed, roles: ATTENDANTS },
      { to: '/painel/qrcodes', label: 'QR codes das mesas', icon: QrCode, roles: ['ADMIN'] },
    ],
  },
  {
    title: 'Financeiro',
    items: [{ to: '/painel/caixa', label: 'Caixa e relatórios', icon: Wallet, roles: ['ADMIN', 'ATTENDANT'] }],
  },
  {
    title: 'Arena',
    items: [
      { to: '/painel/parceiros', label: 'Mural de parceiros', icon: Handshake, roles: ATTENDANTS, anyModule: ['bookings', 'tournaments'] },
      { to: '/painel/configuracoes', label: 'Dados e identidade', icon: Settings, roles: ['ADMIN'] },
      { to: '/painel/usuarios', label: 'Usuários', icon: UserCog, roles: ['ADMIN'] },
      { to: '/painel/auditoria', label: 'Histórico de ações', icon: History, roles: MANAGERS },
    ],
  },
];

export default function AdminLayout() {
  const { loading, user, arena, logout, can, hasModule } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();
  if (loading) return <Spinner />;
  if (!user) return <Navigate to="/painel/login" replace state={{ from: location.pathname }} />;

  const sections = SECTIONS.filter((s) => !s.module || hasModule(s.module))
    .map((s) => ({ ...s, items: s.items.filter((i) => (!i.roles || can(i.roles)) && (!i.anyModule || i.anyModule.some(hasModule))) }))
    .filter((s) => s.items.length);

  const nav = (
    <nav className="flex flex-col gap-4" aria-label="Menu do painel">
      {sections.map((s, i) => (
        <div key={s.title || i}>
          {s.title && <p className="mb-1 px-2.5 text-[10px] font-semibold tracking-[0.1em] text-white/40 uppercase">{s.title}</p>}
          <ul className="flex flex-col gap-px">
            {s.items.map((item) => (
              <li key={item.to}>
                <NavLink
                  to={item.to}
                  end={item.end}
                  onClick={() => setOpen(false)}
                  className={({ isActive }) =>
                    `relative flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] font-medium transition ${
                      isActive
                        ? 'bg-white/10 text-white before:absolute before:inset-y-1.5 before:-left-4 before:w-0.5 before:rounded-r before:bg-accent'
                        : 'text-white/65 hover:bg-white/5 hover:text-white'
                    }`
                  }
                >
                  <item.icon className="size-3.5 shrink-0 opacity-80" aria-hidden="true" />
                  {item.label}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );

  return (
    <div className="min-h-dvh lg:pl-64">
      {user.impersonatedBy && (
        <div className="sticky top-0 z-40 flex items-center justify-center gap-2 bg-amber-300 px-4 py-1.5 text-xs font-semibold text-amber-950">
          <LifeBuoy className="size-4" aria-hidden="true" /> Modo suporte: você está no painel de {arena.name} como administrador. Tudo fica registrado.
        </div>
      )}
      {/* menu lateral */}
      <aside
        className={`fixed inset-y-0 left-0 z-30 flex w-64 flex-col bg-ink p-4 text-white transition-transform lg:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`}
      >
        <div className="-mx-4 mb-4 flex items-center justify-between border-b border-white/10 px-4 pb-3">
          <Link to="/painel" className="flex items-center gap-2 rounded px-1 py-1.5">
            {arena.logoUrl ? (
              <img src={assetUrl(arena.logoUrl)} alt={arena.name} className="h-8 max-w-36 object-contain" />
            ) : (
              <span className="font-display text-base font-bold text-white">{arena.name}</span>
            )}
          </Link>
          <button type="button" className="rounded p-1 hover:bg-white/10 lg:hidden" onClick={() => setOpen(false)} aria-label="Fechar menu">
            <X className="size-4" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto pr-1">{nav}</div>
        <div className="-mx-4 -mb-4 mt-4 flex items-center gap-2.5 border-t border-white/10 px-4 py-3">
          <span className="flex size-7 shrink-0 items-center justify-center rounded bg-white/10 text-[11px] font-bold">{user.name?.slice(0, 1).toUpperCase()}</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[13px] font-semibold leading-tight">{user.name}</p>
            <p className="truncate text-[11px] text-white/50">{ROLES[user.role]}</p>
          </div>
          <button type="button" onClick={logout} className="rounded p-1.5 text-white/60 hover:bg-white/10 hover:text-white" aria-label="Sair">
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>
      {open && <div className="fixed inset-0 z-20 bg-black/40 lg:hidden" onClick={() => setOpen(false)} aria-hidden="true" />}

      <header className="sticky top-0 z-10 flex h-12 items-center justify-between gap-3 border-b border-line bg-sand/90 px-4 backdrop-blur lg:px-8">
        <button type="button" className="rounded p-1.5 hover:bg-sand-2 lg:hidden" onClick={() => setOpen(true)} aria-label="Abrir menu">
          <MenuIcon className="size-4" />
        </button>
        <p className="truncate font-display text-sm font-bold lg:hidden">{arena.name}</p>
        <a href="/" target="_blank" rel="noreferrer" className="ml-auto inline-flex items-center gap-1.5 text-[13px] font-semibold text-muted hover:text-ink">
          Ver portal <ExternalLink className="size-3.5" aria-hidden="true" />
        </a>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
