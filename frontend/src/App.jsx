import { lazy, Suspense, useState } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { arenaSlug, isPlatformHost } from './lib/api.js';
import { ArenaProvider, AuthProvider } from './lib/context.jsx';
import { Spinner } from './components/ui.jsx';

// Portal público
const PortalLayout = lazy(() => import('./pages/public/PortalLayout.jsx'));
const Home = lazy(() => import('./pages/public/Home.jsx'));
const RankingPage = lazy(() => import('./pages/public/Ranking.jsx'));
const Stages = lazy(() => import('./pages/public/Stages.jsx'));
const StagePage = lazy(() => import('./pages/public/StagePage.jsx'));
const CategoryBoard = lazy(() => import('./pages/public/CategoryBoard.jsx'));
const AthletePage = lazy(() => import('./pages/public/AthletePage.jsx'));
const Booking = lazy(() => import('./pages/public/Booking.jsx'));
const BookingStatus = lazy(() => import('./pages/public/BookingStatus.jsx'));
const Menu = lazy(() => import('./pages/public/Menu.jsx'));
const OrderStatus = lazy(() => import('./pages/public/OrderStatus.jsx'));
const PartnersPage = lazy(() => import('./pages/public/Partners.jsx'));
const WaitlistStatus = lazy(() => import('./pages/public/WaitlistStatus.jsx'));

// Painel da arena
const AdminLayout = lazy(() => import('./pages/admin/AdminLayout.jsx'));
const AdminLogin = lazy(() => import('./pages/admin/Login.jsx'));
const SupportEntry = lazy(() => import('./pages/admin/SupportEntry.jsx'));
const Dashboard = lazy(() => import('./pages/admin/Dashboard.jsx'));
const Circuits = lazy(() => import('./pages/admin/Circuits.jsx'));
const Categories = lazy(() => import('./pages/admin/Categories.jsx'));
const Athletes = lazy(() => import('./pages/admin/Athletes.jsx'));
const AdminStages = lazy(() => import('./pages/admin/Stages.jsx'));
const StageDetail = lazy(() => import('./pages/admin/StageDetail.jsx'));
const Scoring = lazy(() => import('./pages/admin/Scoring.jsx'));
const AdminRanking = lazy(() => import('./pages/admin/Ranking.jsx'));
const Posts = lazy(() => import('./pages/admin/Posts.jsx'));
const Agenda = lazy(() => import('./pages/admin/Agenda.jsx'));
const Bookings = lazy(() => import('./pages/admin/Bookings.jsx'));
const Courts = lazy(() => import('./pages/admin/Courts.jsx'));
const Orders = lazy(() => import('./pages/admin/Orders.jsx'));
const MenuAdmin = lazy(() => import('./pages/admin/MenuAdmin.jsx'));
const QrCodes = lazy(() => import('./pages/admin/QrCodes.jsx'));
const Settings = lazy(() => import('./pages/admin/Settings.jsx'));
const Users = lazy(() => import('./pages/admin/Users.jsx'));
const Audit = lazy(() => import('./pages/admin/Audit.jsx'));
const Finance = lazy(() => import('./pages/admin/Finance.jsx'));
const Waitlist = lazy(() => import('./pages/admin/Waitlist.jsx'));
const PartnersAdmin = lazy(() => import('./pages/admin/PartnersAdmin.jsx'));

// Painel master
const MasterLayout = lazy(() => import('./pages/master/MasterLayout.jsx'));
const MasterLogin = lazy(() => import('./pages/master/Login.jsx'));
const MasterDashboard = lazy(() => import('./pages/master/Dashboard.jsx'));
const MasterArenas = lazy(() => import('./pages/master/Arenas.jsx'));
const MasterArena = lazy(() => import('./pages/master/ArenaDetail.jsx'));

export default function App() {
  return (
    <Suspense fallback={<Spinner />}>
      <Routes>
        <Route path="/master/login" element={<MasterLogin />} />
        <Route path="/master" element={<MasterLayout />}>
          <Route index element={<MasterDashboard />} />
          <Route path="arenas" element={<MasterArenas />} />
          <Route path="arenas/:id" element={<MasterArena />} />
        </Route>

        <Route path="/painel/*" element={arenaSlug ? <ArenaAdmin /> : <NoArena />} />
        <Route path="/*" element={arenaSlug ? <Portal /> : isPlatformHost() ? <Navigate to="/master" replace /> : <NoArena />} />
      </Routes>
    </Suspense>
  );
}

function ArenaAdmin() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="login" element={<AdminLogin />} />
        <Route path="suporte" element={<SupportEntry />} />
        <Route element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="etapas" element={<AdminStages />} />
          <Route path="etapas/:id" element={<StageDetail />} />
          <Route path="circuitos" element={<Circuits />} />
          <Route path="categorias" element={<Categories />} />
          <Route path="atletas" element={<Athletes />} />
          <Route path="ranking" element={<AdminRanking />} />
          <Route path="pontuacao" element={<Scoring />} />
          <Route path="posts" element={<Posts />} />
          <Route path="agenda" element={<Agenda />} />
          <Route path="reservas" element={<Bookings />} />
          <Route path="quadras" element={<Courts />} />
          <Route path="pedidos" element={<Orders />} />
          <Route path="cardapio" element={<MenuAdmin />} />
          <Route path="qrcodes" element={<QrCodes />} />
          <Route path="configuracoes" element={<Settings />} />
          <Route path="usuarios" element={<Users />} />
          <Route path="auditoria" element={<Audit />} />
          <Route path="caixa" element={<Finance />} />
          <Route path="lista-de-espera" element={<Waitlist />} />
          <Route path="parceiros" element={<PartnersAdmin />} />
          <Route path="*" element={<Navigate to="/painel" replace />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}

function Portal() {
  return (
    <ArenaProvider>
      <Routes>
        <Route element={<PortalLayout />}>
          <Route index element={<Home />} />
          <Route path="ranking" element={<RankingPage />} />
          <Route path="etapas" element={<Stages />} />
          <Route path="etapas/:id" element={<StagePage />} />
          <Route path="categoria/:id" element={<CategoryBoard />} />
          <Route path="atletas/:id" element={<AthletePage />} />
          <Route path="reservar" element={<Booking />} />
          <Route path="reserva/:code" element={<BookingStatus />} />
          <Route path="cardapio" element={<Menu />} />
          <Route path="pedido/:code" element={<OrderStatus />} />
          <Route path="parceiros" element={<PartnersPage />} />
          <Route path="espera/:code" element={<WaitlistStatus />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </ArenaProvider>
  );
}

// Sem arena identificada (desenvolvimento ou endereço errado)
function NoArena() {
  const [slug, setSlug] = useState('');
  return (
    <main className="flex min-h-dvh items-center justify-center bg-ink p-6 text-white">
      <div className="w-full max-w-sm">
        <h1 className="h-display text-2xl">Qual arena?</h1>
        <p className="mt-2 text-sm text-white/70">Este endereço não identifica uma arena. Informe o subdomínio da arena para abrir o portal.</p>
        <form
          className="mt-6 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (slug.trim()) window.location.href = `/?arena=${encodeURIComponent(slug.trim().toLowerCase())}`;
          }}
        >
          <label htmlFor="slug" className="sr-only">
            Subdomínio da arena
          </label>
          <input id="slug" className="input text-ink" placeholder="ex.: sandwinner" value={slug} onChange={(e) => setSlug(e.target.value)} />
          <button className="btn-brand" type="submit">
            Abrir
          </button>
        </form>
        <a href="/master" className="mt-6 inline-block text-sm text-white/70 underline">
          Painel da plataforma
        </a>
      </div>
    </main>
  );
}
