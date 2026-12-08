import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import morgan from 'morgan';
import { env } from './config/env.js';
import { authenticate, requireRole, MANAGERS, ROLES } from './middleware/auth.js';
import { resolvePublicArena, requireModule } from './middleware/arena.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';
import { asyncHandler } from './lib/http.js';
import { audit } from './lib/audit.js';
import { handleUpload, saveImage, uploadRoot } from './lib/uploads.js';
import authRoutes from './modules/auth.js';
import usersRoutes from './modules/users.js';
import platformRoutes from './modules/platform.js';
import { settingsRouter, seasonsRouter } from './modules/settings.js';
import circuitsRoutes from './modules/circuits.js';
import categoriesRoutes from './modules/categories.js';
import athletesRoutes from './modules/athletes.js';
import stagesRoutes from './modules/stages.js';
import tournamentRoutes from './modules/tournament.js';
import { scoringRouter, rankingsRouter } from './modules/scoring.js';
import { dashboardRouter, auditRouter } from './modules/dashboard.js';
import exportsRoutes from './modules/exports.js';
import publicRoutes, { publicArena } from './modules/public.js';
import { adminBookingsRouter, publicBookingsRouter } from './modules/bookings.js';
import { adminMenuRouter, publicMenuRouter } from './modules/menu.js';
import financeRoutes from './modules/finance.js';
import { publicPartnersRouter, adminPartnersRouter } from './modules/partners.js';

// Aceita o frontend em qualquer subdomínio da plataforma, além das origens configuradas
function corsOrigin(origin, callback) {
  if (!origin) return callback(null, true);
  try {
    const host = new URL(origin).hostname;
    const ok =
      env.corsOrigin.includes(origin) ||
      (env.platformDomain && (host === env.platformDomain || host.endsWith(`.${env.platformDomain}`)));
    // domínios próprios das arenas são liberados pelo proxy (Nginx); aqui fica a lista fixa
    callback(null, ok);
  } catch {
    callback(null, false);
  }
}

export function createApp() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } }));
  app.use(cors({ origin: corsOrigin, allowedHeaders: ['Content-Type', 'Authorization', 'X-Arena'] }));
  app.use(express.json({ limit: '1mb' }));
  if (!env.isProduction && env.nodeEnv !== 'test') app.use(morgan('dev'));

  app.get('/api/health', (_req, res) => res.json({ ok: true }));

  // Imagens enviadas (logos, fotos). Somente arquivos; sem listagem de pastas.
  app.use('/uploads', express.static(uploadRoot(), { index: false, dotfiles: 'deny', maxAge: '7d' }));

  // ---------- Portal público de cada arena (sem login) ----------
  const pub = express.Router();
  pub.use(resolvePublicArena);
  pub.get('/arena', (req, res) => res.json(publicArena(req.arena)));
  pub.use('/bookings', requireModule('bookings'), publicBookingsRouter);
  pub.use('/menu', requireModule('menu'), publicMenuRouter);
  // mural de parceiros: para arenas com reservas ou torneios
  pub.use('/partners', requireModule(['bookings', 'tournaments']), publicPartnersRouter);
  pub.use('/', requireModule('tournaments'), publicRoutes);
  app.use('/api/public', pub);

  // ---------- Login ----------
  app.use('/api/auth', authRoutes);

  // ---------- Painel da plataforma (dono do sistema) ----------
  app.use('/api/platform', platformRoutes);

  // ---------- Painel da arena ----------
  const admin = express.Router();
  admin.use(authenticate);
  admin.use('/dashboard', dashboardRouter);
  admin.use('/users', usersRoutes);
  admin.use('/settings', settingsRouter);
  admin.use('/audit-logs', auditRouter);
  admin.post('/uploads', requireRole(ROLES.ADMIN, ...MANAGERS), handleUpload, asyncHandler(async (req, res) => {
    const url = await saveImage(req.file, `arena-${req.arenaId}`);
    await audit(req, { action: 'UPLOAD', entity: 'File', summary: 'Imagem enviada', details: { url } });
    res.status(201).json({ url });
  }));
  // módulo de agendamento
  admin.use('/', requireModuleFor(['/courts', '/blocks', '/agenda', '/bookings', '/waitlist'], 'bookings'), adminBookingsRouter);
  // caixa e relatório financeiro (reservas, bar e lançamentos)
  admin.use('/finance', financeRoutes);
  admin.use('/partners', requireModule(['bookings', 'tournaments']), adminPartnersRouter);
  // módulo de cardápio
  admin.use('/menu', requireModule('menu'), adminMenuRouter);
  // módulo de torneios
  const tournaments = express.Router();
  tournaments.use(requireModule('tournaments'));
  tournaments.use('/seasons', seasonsRouter);
  tournaments.use('/circuits', circuitsRoutes);
  tournaments.use('/categories', categoriesRoutes);
  tournaments.use('/athletes', athletesRoutes);
  tournaments.use('/stages', stagesRoutes);
  tournaments.use('/scoring-rules', scoringRouter);
  tournaments.use('/rankings', rankingsRouter);
  tournaments.use('/exports', exportsRoutes);
  tournaments.use('/', tournamentRoutes);
  admin.use('/', tournaments);
  app.use('/api/admin', admin);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

// Aplica a checagem de módulo apenas aos caminhos daquele módulo
function requireModuleFor(prefixes, name) {
  const check = requireModule(name);
  return (req, res, next) => (prefixes.some((p) => req.path === p || req.path.startsWith(`${p}/`)) ? check(req, res, next) : next());
}
