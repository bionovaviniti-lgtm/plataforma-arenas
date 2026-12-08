// Prepara um banco novo (produção/testes) com uma arena copiada do banco local:
//   - usuário master da plataforma (SUPERADMIN)
//   - a arena (nome, cores, cidade, módulos, regras de reserva/cardápio) e a logo
//   - quadras com horários, cardápio (com fotos) e a tabela de pontos padrão
//   - um administrador da arena
// Não copia movimento (reservas, pedidos, caixa) nem torneios: o ranking entra depois
// pelo scripts/import-ranking-planilha.js.
//
// Uso (a partir da pasta backend), com o banco de destino no .env.production:
//   node --env-file=.env.production scripts/bootstrap-producao.js --arena sandwinner --source "<DATABASE_URL local>"
// As senhas são geradas e mostradas uma única vez no final. Troque-as no painel depois do primeiro acesso.
import 'dotenv/config';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import pg from 'pg';
import { prisma } from '../src/lib/prisma.js';
import { forArena } from '../src/lib/tenant.js';
import { saveImage, uploadRoot } from '../src/lib/uploads.js';

const args = process.argv.slice(2);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const SLUG = opt('arena');
const SOURCE = opt('source');
const MASTER_EMAIL = opt('master-email') || 'master@plataforma.local';
const ADMIN_EMAIL = opt('admin-email') || `admin@${SLUG}.local`;
if (!SLUG || !SOURCE) {
  console.error('Uso: node --env-file=.env.production scripts/bootstrap-producao.js --arena <slug> --source "<DATABASE_URL de origem>"');
  process.exit(1);
}
if (SOURCE === process.env.DATABASE_URL) {
  console.error('Origem e destino são o mesmo banco. Confira o .env.production.');
  process.exit(1);
}

const password = () => randomBytes(9).toString('base64url');
const omit = (row, ...keys) => Object.fromEntries(Object.entries(row).filter(([k]) => !keys.includes(k)));

// Reenvia uma imagem do upload local para o armazenamento de destino (Vercel Blob, se configurado)
const skippedImages = [];
async function copyImage(url, folder) {
  if (!url || url.startsWith('http')) return url;
  // sem a chave do Vercel Blob a imagem ficaria só no disco desta máquina (link quebrado na nuvem)
  if (!process.env.BLOB_READ_WRITE_TOKEN) { skippedImages.push(url); return null; }
  const rel = url.replace(/^.*?\/uploads\//, '');
  const buffer = await fs.readFile(path.join(uploadRoot(), rel));
  return saveImage({ buffer }, folder);
}

async function main() {
  const src = new pg.Client({ connectionString: SOURCE });
  await src.connect();
  const q = async (sql, p) => (await src.query(sql, p)).rows;
  const [arenaSrc] = await q('select * from arenas where slug = $1', [SLUG]);
  if (!arenaSrc) throw new Error(`Arena "${SLUG}" não existe no banco de origem.`);

  if (await prisma.arena.findUnique({ where: { slug: SLUG } })) {
    throw new Error(`A arena "${SLUG}" já existe no banco de destino. Nada foi feito.`);
  }

  const courts = await q('select * from courts where "arenaId" = $1 order by "order", id', [arenaSrc.id]);
  const hours = await q('select * from court_hours where "arenaId" = $1', [arenaSrc.id]);
  const menuCats = await q('select * from menu_categories where "arenaId" = $1 order by "order", id', [arenaSrc.id]);
  const menuItems = await q('select * from menu_items where "arenaId" = $1 order by "order", id', [arenaSrc.id]);
  const [defaultRule] = await q('select * from scoring_rules where "arenaId" = $1 and "isDefault" = true limit 1', [arenaSrc.id]);
  await src.end();

  const masterPass = password();
  const adminPass = password();
  const masterExists = await prisma.adminUser.findUnique({ where: { email: MASTER_EMAIL } });

  // imagens primeiro (fora da transação: é envio de arquivo)
  const folder = `arena-${SLUG}`;
  const logoUrl = await copyImage(arenaSrc.logoUrl, folder);
  const itemImages = new Map();
  for (const it of menuItems) itemImages.set(it.id, await copyImage(it.imageUrl, folder));

  const out = await prisma.$transaction(async (tx) => {
    if (!masterExists) {
      await tx.adminUser.create({
        data: { name: 'Dono da plataforma', email: MASTER_EMAIL, passwordHash: await bcrypt.hash(masterPass, 12), role: 'SUPERADMIN' },
      });
    }
    const arena = await tx.arena.create({
      data: {
        ...omit(arenaSrc, 'id', 'createdAt', 'updatedAt', 'orderSeq', 'logoUrl'),
        logoUrl,
      },
    });
    await tx.adminUser.create({
      data: { arenaId: arena.id, name: 'Administrador', email: ADMIN_EMAIL, passwordHash: await bcrypt.hash(adminPass, 12), role: 'ADMIN' },
    });
    return arena;
  }, { timeout: 60000 });

  // dados da arena pelo cliente isolado (grava arenaId automaticamente)
  const db = forArena(out.id);
  await db.$transaction(async (tx) => {
    const courtIds = new Map();
    for (const c of courts) {
      const created = await tx.court.create({ data: omit(c, 'id', 'arenaId', 'createdAt', 'updatedAt') });
      courtIds.set(c.id, created.id);
    }
    if (hours.length) {
      await tx.courtHours.createMany({ data: hours.map((h) => ({ ...omit(h, 'id', 'arenaId'), courtId: courtIds.get(h.courtId) })) });
    }
    const catIds = new Map();
    for (const c of menuCats) {
      const created = await tx.menuCategory.create({ data: omit(c, 'id', 'arenaId') });
      catIds.set(c.id, created.id);
    }
    for (const it of menuItems) {
      await tx.menuItem.create({
        data: { ...omit(it, 'id', 'arenaId', 'createdAt', 'updatedAt'), categoryId: catIds.get(it.categoryId), imageUrl: itemImages.get(it.id) },
      });
    }
    if (defaultRule) {
      await tx.scoringRule.create({ data: omit(defaultRule, 'id', 'arenaId', 'createdAt', 'updatedAt', 'circuitId', 'categoryId', 'stageId') });
    }
    await tx.auditLog.create({
      data: { arenaId: out.id, action: 'CREATE', entity: 'Arena', entityId: String(out.id), summary: 'Arena preparada a partir do ambiente local (configuração, quadras e cardápio)' },
    });
  }, { timeout: 60000 });

  console.log(`\nArena "${out.name}" criada (id ${out.id}): ${courts.length} quadras, ${hours.length} faixas de horário, ${menuItems.length} itens de cardápio.`);
  console.log(`Logo: ${logoUrl || '(sem logo)'}`);
  if (skippedImages.length) {
    console.log(`\nAtenção: ${skippedImages.length} imagem(ns) não copiada(s) (falta BLOB_READ_WRITE_TOKEN no .env.production).`);
    console.log('Envie a logo em Painel > Dados e identidade e as fotos em Cardápio, já no endereço do Vercel.');
  }
  console.log('\nAcessos (anote agora: as senhas não ficam salvas em lugar nenhum):');
  if (masterExists) console.log(`  Master:        ${MASTER_EMAIL} (já existia, senha mantida)`);
  else console.log(`  Master:        ${MASTER_EMAIL}  /  ${masterPass}`);
  console.log(`  Admin da arena: ${ADMIN_EMAIL}  /  ${adminPass}`);
}

main()
  .catch((e) => { console.error('\nErro:', e.message); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
