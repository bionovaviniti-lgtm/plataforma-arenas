import { NavLink, Outlet, Link } from 'react-router-dom';
import { Home, BarChart3, Trophy, CalendarPlus, UtensilsCrossed, AtSign, MessageCircle, MapPin, Handshake } from 'lucide-react';
import { useArena } from '../../lib/context.jsx';
import { assetUrl } from '../../lib/api.js';
import { Spinner } from '../../components/ui.jsx';

export function useNav(arena) {
  const m = arena?.modules || {};
  return [
    { to: '/', label: 'Início', icon: Home, end: true, show: true },
    { to: '/ranking', label: 'Ranking', icon: BarChart3, show: m.tournaments },
    { to: '/etapas', label: 'Etapas', icon: Trophy, show: m.tournaments },
    { to: '/reservar', label: 'Reservar', icon: CalendarPlus, show: m.bookings },
    { to: '/cardapio', label: 'Cardápio', icon: UtensilsCrossed, show: m.menu },
    { to: '/parceiros', label: 'Parceiros', icon: Handshake, show: m.bookings || m.tournaments },
  ].filter((i) => i.show);
}

export const whatsappLink = (n) => (n ? `https://wa.me/55${n.replace(/\D/g, '').replace(/^55/, '')}` : null);

export default function PortalLayout() {
  const { arena, loading, error } = useArena();
  const nav = useNav(arena);
  if (loading) return <Spinner />;
  if (error || !arena)
    return (
      <main className="flex min-h-dvh items-center justify-center bg-ink p-6 text-center text-white">
        <div>
          <h1 className="h-display text-2xl">Arena não encontrada</h1>
          <p className="mt-2 text-white/70">{error || 'Confira o endereço digitado.'}</p>
        </div>
      </main>
    );

  return (
    <div className="flex min-h-dvh flex-col pb-20 md:pb-0">
      <header className="sticky top-0 z-30 bg-ink text-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4">
          <Link to="/" className="flex min-w-0 items-center gap-3">
            {arena.logoUrl ? (
              <img src={assetUrl(arena.logoUrl)} alt={arena.name} className="h-9 max-w-40 object-contain" />
            ) : (
              <span className="truncate font-display text-lg font-extrabold">{arena.name}</span>
            )}
          </Link>
          <nav className="ml-auto hidden gap-1 md:flex" aria-label="Seções do portal">
            {nav.map((i) => (
              <NavLink
                key={i.to}
                to={i.to}
                end={i.end}
                className={({ isActive }) => `rounded-full px-4 py-2 text-sm font-semibold transition ${isActive ? 'bg-brand-2 text-ink' : 'text-white/80 hover:text-white'}`}
              >
                {i.label}
              </NavLink>
            ))}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="mt-12 border-t-4 border-brand-2 bg-ink text-white/75">
        <div className="mx-auto flex max-w-6xl flex-col gap-5 px-4 pt-8 pb-6 md:flex-row md:items-center md:justify-between">
          {arena.logoUrl ? (
            <img src={assetUrl(arena.logoUrl)} alt={arena.name} className="h-8 max-w-40 self-start object-contain md:self-auto" />
          ) : (
            <span className="font-display text-base font-bold text-white">{arena.name}</span>
          )}
          <ul className="flex flex-col gap-2 text-[13px] md:flex-row md:gap-6">
            {(arena.address || arena.city) && (
              <li className="flex items-center gap-2">
                <MapPin className="size-3.5 shrink-0 text-brand-2" aria-hidden="true" /> {[arena.address, arena.city].filter(Boolean).join(' · ')}
              </li>
            )}
            {arena.whatsapp && (
              <li>
                <a className="flex items-center gap-2 hover:text-white" href={whatsappLink(arena.whatsapp)} target="_blank" rel="noreferrer">
                  <MessageCircle className="size-3.5 shrink-0 text-brand-2" aria-hidden="true" /> {arena.whatsapp}
                </a>
              </li>
            )}
            {arena.instagram && (
              <li>
                <a className="flex items-center gap-2 hover:text-white" href={`https://instagram.com/${arena.instagram.replace('@', '')}`} target="_blank" rel="noreferrer">
                  <AtSign className="size-3.5 shrink-0 text-brand-2" aria-hidden="true" /> {arena.instagram}
                </a>
              </li>
            )}
          </ul>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 text-[11px] text-white/45">
            <span>
              © {new Date().getFullYear()} {arena.name}
            </span>
            <Link to="/painel" className="inline-flex items-center gap-1 rounded px-1.5 py-1 hover:bg-white/5 hover:text-white">
              Área da arena
            </Link>
          </div>
        </div>
      </footer>

      <nav
        className="fixed inset-x-0 bottom-0 z-30 flex border-t border-white/10 bg-ink/95 pb-[env(safe-area-inset-bottom)] shadow-[0_-6px_16px_rgb(0_0_0/0.18)] backdrop-blur md:hidden"
        aria-label="Seções do portal"
      >
        {nav.map((i) => (
          <NavLink
            key={i.to}
            to={i.to}
            end={i.end}
            className={({ isActive }) =>
              `relative flex min-w-0 flex-1 flex-col items-center gap-1 pt-2.5 pb-2 text-[10px] font-semibold tracking-wide transition-colors ${
                isActive ? 'text-brand-2 before:absolute before:inset-x-3 before:top-0 before:h-0.5 before:rounded-b before:bg-brand-2' : 'text-white/60 hover:text-white'
              }`
            }
          >
            <i.icon className="size-[18px]" aria-hidden="true" />
            {i.label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

/** Faixa de título das páginas do portal */
export function PortalHero({ title, subtitle, children }) {
  return (
    <section className="court-lines bg-ink text-white">
      <div className="mx-auto max-w-6xl px-4 pt-8 pb-10">
        <h1 className="h-display text-3xl sm:text-4xl">{title}</h1>
        {subtitle && <p className="mt-2 max-w-2xl text-white/70">{subtitle}</p>}
        {children}
      </div>
    </section>
  );
}
