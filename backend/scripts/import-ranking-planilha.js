// Importa uma planilha de ranking (uma aba por categoria) para um circuito da arena.
//
// Formato esperado de cada aba:
//   linha 1: (vazio) | data | data | ... | TOTAL | RANKING
//   demais:  APELIDO | pontos | pontos | ... | total | posição
// Abas cujo nome começa com "SUPER 8" são individuais (parceiro rotativo) e usam a tabela
// da aba "PONTOS SUPER 8"; as demais são semanais em dupla (150/120/90/70/50).
//
// Uso (a partir da pasta backend):
//   node scripts/import-ranking-planilha.js "<arquivo.xlsx>" --arena sandwinner            -> só simula
//   node scripts/import-ranking-planilha.js "<arquivo.xlsx>" --arena sandwinner --apply    -> grava
//   ... --apply --replace   -> apaga e refaz o circuito importado (se já existir)
import 'dotenv/config';
import ExcelJS from 'exceljs';
import { prisma } from '../src/lib/prisma.js';
import { forArena } from '../src/lib/tenant.js';
import { recomputeRanking } from '../src/services/tournament.js';

// ---------------------------------------------------------------------------
// Configuração desta importação
// ---------------------------------------------------------------------------
const CIRCUIT = {
  name: '2º Semestre 2026',
  seasonName: '2026',
  year: 2026,
  period: 'SEMIANNUAL',
  startDate: '2026-07-01',
  endDate: '2026-12-31',
  status: 'ACTIVE',
};
const SPORT = 'BEACH_TENNIS';

const WEEKLY_PLACEMENTS = [
  { from: 1, to: 1, points: 150 },
  { from: 2, to: 2, points: 120 },
  { from: 3, to: 3, points: 90 },
  { from: 4, to: 4, points: 70 },
  { from: 5, to: 5, points: 50 },
];

// Datas que faltam no cabeçalho da planilha: aba -> { índice da coluna (1 = primeira coluna de pontos): 'AAAA-MM-DD' }
const MISSING_DATES = { 'SUPER 8 FEM E': { 1: '2026-11-02' } };

// Mesma pessoa com grafias diferentes (confirmado pela arena): grafia da planilha -> nome a usar
const ALIASES = {
  'IDI': 'IDIANE',
  'PAULA D': 'PAULA DAROLD',
  'DANI R': 'DANI REFATTI',
  'LU SCHWAB': 'LUCIANE SCHWAB',
  'BRUNA D': 'BRUNA DAL VESCO',
  'LETICIA F': 'LETÍCIA F',
  'LETICIA': 'LETICIA R',
  'KARINA': 'KARINA P',
  'DIEGO': 'DIEGO M',
  'FERNANDO': 'FERNANDO D',
  'SCHWAB': 'JORGE SCHWAB',
};

// Acentos dos nomes próprios mais comuns (a planilha está sem acento)
const ACCENTS = {
  ALEMAO: 'Alemão', ANDRE: 'André', OTAVIO: 'Otávio', CESAR: 'César', ROGERIO: 'Rogério', VITORIA: 'Vitória',
  NATALIA: 'Natália', LETICIA: 'Letícia', MONICA: 'Mônica', DEBORA: 'Débora', JOSE: 'José', THALIA: 'Thália',
  JHON: 'Jhon', HEUGENIO: 'Heugenio',
};
const LOWER_WORDS = new Set(['DE', 'DA', 'DO', 'DOS', 'DAS', 'E']);

// ---------------------------------------------------------------------------

const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));
const flag = (n) => args.includes(`--${n}`);
const opt = (n) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : undefined; };
const APPLY = flag('apply');
const REPLACE = flag('replace');
const ARENA_SLUG = opt('arena');
if (!file || !ARENA_SLUG) {
  console.error('Uso: node scripts/import-ranking-planilha.js "<arquivo.xlsx>" --arena <slug> [--apply] [--replace]');
  process.exit(1);
}

const norm = (s) => String(s ?? '').trim().replace(/\s+/g, ' ').toUpperCase();
const stripAccents = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '');

function prettyName(raw) {
  return raw.split(' ').map((w, i) => {
    const key = stripAccents(w);
    if (ACCENTS[key]) return ACCENTS[key];
    if (i > 0 && LOWER_WORDS.has(key)) return w.toLowerCase();
    if (w.length === 1) return w; // inicial do sobrenome: "Diego M"
    return w.charAt(0) + w.slice(1).toLowerCase();
  }).join(' ');
}

function cellValue(v) {
  if (v && typeof v === 'object') {
    if (v instanceof Date) return v;
    if ('result' in v) return v.result;
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
  }
  return v;
}

function toIsoDate(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'number' && v > 40000) return new Date(Date.UTC(1899, 11, 30) + v * 864e5).toISOString().slice(0, 10);
  return null;
}

const fmtDay = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function sheetMeta(sheetName) {
  const n = norm(sheetName);
  const superEight = n.startsWith('SUPER 8');
  const rest = n.replace(/^SUPER 8\s*/, '');
  const [gender, ...levelParts] = rest.split(' ');
  const level = levelParts.join(' ');
  const male = gender.startsWith('MASC');
  const genderLabel = male ? 'Masculino' : 'Feminino';
  return {
    key: n,
    superEight,
    male,
    categoryName: `${superEight ? 'Super 8 ' : ''}${genderLabel} ${level}`,
    stageGroup: `${superEight ? 'Super 8' : 'Semanal'} ${genderLabel}`,
  };
}

async function readWorkbook(path) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const sheets = [];
  let superEightPlacements = null;
  const warnings = [];

  for (const ws of wb.worksheets) {
    const name = norm(ws.name);
    const rows = [];
    ws.eachRow({ includeEmpty: false }, (row) => rows.push(row.values.slice(1).map(cellValue)));

    if (name === 'PONTOS SUPER 8') {
      superEightPlacements = rows
        .map((r) => ({ place: parseInt(String(r[0]), 10), points: Number(r[1]) }))
        .filter((r) => r.place && r.points)
        .map((r) => ({ from: r.place, to: r.place, points: r.points }));
      continue;
    }

    const header = rows[0] || [];
    const totalIdx = header.findIndex((v) => norm(v) === 'TOTAL');
    if (totalIdx < 0) { warnings.push(`Aba "${ws.name}" ignorada: sem coluna TOTAL.`); continue; }
    const columns = [];
    for (let c = 1; c < totalIdx; c++) {
      const date = toIsoDate(header[c]) || MISSING_DATES[name]?.[c] || null;
      columns.push({ c, date });
    }
    const athletes = [];
    for (const r of rows.slice(1)) {
      const sheetNameRaw = norm(r[0]);
      if (!sheetNameRaw) continue;
      const results = [];
      for (const { c, date } of columns) {
        const pts = Number(r[c]) || 0;
        if (!pts) continue;
        if (!date) { warnings.push(`${ws.name}: ${sheetNameRaw} tem ${pts} pontos numa coluna sem data (ignorado).`); continue; }
        results.push({ date, points: pts });
      }
      athletes.push({ sheetName: sheetNameRaw, sheetTotal: r[totalIdx] === '' || r[totalIdx] == null ? null : Number(r[totalIdx]), results });
    }
    sheets.push({ ...sheetMeta(ws.name), sheetLabel: ws.name.trim(), athletes });
  }
  if (!superEightPlacements?.length) throw new Error('Aba "PONTOS SUPER 8" não encontrada ou vazia.');
  return { sheets, superEightPlacements, warnings };
}

function placementFor(points, placements) {
  const p = placements.find((x) => x.points === points);
  return p ? p.from : null;
}

async function main() {
  const { sheets, superEightPlacements, warnings } = await readWorkbook(file);

  // --- montar o plano em memória -------------------------------------------------
  const people = new Map(); // nome canônico (maiúsculo) -> { fullName, sheets:Set, aliases:Set }
  const stages = new Map(); // "grupo|data" -> { name, date, group, superEight, categories: Map(categoryName -> entries[]) }
  const problems = [];

  for (const sh of sheets) {
    const placements = sh.superEight ? superEightPlacements : WEEKLY_PLACEMENTS;
    for (const a of sh.athletes) {
      const canonical = norm(ALIASES[a.sheetName] || a.sheetName);
      if (!people.has(canonical)) people.set(canonical, { fullName: prettyName(canonical), sheets: new Set(), aliases: new Set() });
      const person = people.get(canonical);
      person.sheets.add(sh.sheetLabel);
      if (canonical !== a.sheetName) person.aliases.add(a.sheetName);

      const sum = a.results.reduce((s, r) => s + r.points, 0);
      if (a.sheetTotal !== null && a.sheetTotal !== sum) problems.push(`${sh.sheetLabel}: ${a.sheetName} soma ${sum} mas TOTAL diz ${a.sheetTotal}`);

      for (const r of a.results) {
        const placement = placementFor(r.points, placements);
        if (!placement) { problems.push(`${sh.sheetLabel}: ${a.sheetName} tem ${r.points} pontos em ${r.date}, valor fora da tabela`); continue; }
        const key = `${sh.stageGroup}|${r.date}`;
        if (!stages.has(key)) stages.set(key, { name: `${sh.stageGroup} · ${fmtDay(r.date)}`, date: r.date, superEight: sh.superEight, categories: new Map() });
        const st = stages.get(key);
        if (!st.categories.has(sh.categoryName)) st.categories.set(sh.categoryName, []);
        st.categories.get(sh.categoryName).push({ person: canonical, placement, points: r.points });
      }
    }
  }

  // mesma pessoa pontuando em duas categorias no mesmo dia (possível, mas vale conferir)
  const sameDay = [];
  const byPersonDate = new Map();
  for (const st of stages.values()) {
    for (const [cat, entries] of st.categories) {
      for (const e of entries) {
        const k = `${e.person}|${st.date}`;
        if (!byPersonDate.has(k)) byPersonDate.set(k, []);
        byPersonDate.get(k).push(cat);
      }
    }
  }
  for (const [k, cats] of byPersonDate) if (cats.length > 1) { const [p, d] = k.split('|'); sameDay.push(`${people.get(p).fullName} em ${fmtDay(d)}: ${cats.join(' e ')}`); }

  const sortedStages = [...stages.values()].sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));

  // --- relatório --------------------------------------------------------------
  console.log(`\nArquivo: ${file}`);
  console.log(`Categorias (${sheets.length}): ${sheets.map((s) => `${s.categoryName}${s.superEight ? ' [individual]' : ' [dupla]'}`).join(', ')}`);
  console.log(`Atletas distintos: ${people.size}`);
  console.log(`Etapas: ${sortedStages.length}`);
  for (const st of sortedStages) {
    console.log(`  ${st.date}  ${st.name.padEnd(30)} ${[...st.categories].map(([c, e]) => `${c} (${e.length})`).join(', ')}`);
  }
  const unified = [...people.values()].filter((p) => p.aliases.size);
  if (unified.length) {
    console.log('\nNomes unificados:');
    for (const p of unified) console.log(`  ${p.fullName}  <-  ${[...p.aliases].join(', ')}`);
  }
  if (warnings.length) { console.log('\nAvisos:'); warnings.forEach((w) => console.log(`  - ${w}`)); }
  if (problems.length) { console.log('\nDiferenças na planilha:'); problems.forEach((w) => console.log(`  - ${w}`)); }
  if (sameDay.length) { console.log('\nMesma pessoa em duas categorias no mesmo dia (confira):'); sameDay.forEach((w) => console.log(`  - ${w}`)); }

  if (!APPLY) {
    console.log('\nSimulação concluída. Nada foi gravado. Rode de novo com --apply para importar.');
    return;
  }

  // --- gravação ---------------------------------------------------------------
  const arena = await prisma.arena.findUnique({ where: { slug: ARENA_SLUG } });
  if (!arena) throw new Error(`Arena "${ARENA_SLUG}" não encontrada.`);
  const db = forArena(arena.id);

  const existing = await db.circuit.findFirst({ where: { name: CIRCUIT.name } });
  if (existing && !REPLACE) throw new Error(`O circuito "${CIRCUIT.name}" já existe nesta arena. Use --replace para refazer a importação.`);

  const day = (iso) => new Date(`${iso}T03:00:00.000Z`); // meia-noite em America/Sao_Paulo

  const result = await db.$transaction(async (tx) => {
    if (existing) {
      // ordem respeita as restrições: pontos -> inscrições/etapas -> regras -> circuito
      await tx.athleteStagePoints.deleteMany({ where: { circuitId: existing.id } });
      await tx.stage.deleteMany({ where: { circuitId: existing.id } }); // cascata: categorias da etapa e inscrições
      await tx.ranking.deleteMany({ where: { circuitId: existing.id } });
      await tx.rankingHistory.deleteMany({ where: { circuitId: existing.id } });
      await tx.scoringRule.deleteMany({ where: { circuitId: existing.id } });
      await tx.circuit.delete({ where: { id: existing.id } });
    }

    const season =
      (await tx.season.findFirst({ where: { name: CIRCUIT.seasonName } })) ||
      (await tx.season.create({ data: { name: CIRCUIT.seasonName, year: CIRCUIT.year, startDate: day(`${CIRCUIT.year}-01-01`), endDate: day(`${CIRCUIT.year}-12-31`) } }));

    const circuit = await tx.circuit.create({
      data: {
        name: CIRCUIT.name, seasonId: season.id, period: CIRCUIT.period, status: CIRCUIT.status,
        startDate: day(CIRCUIT.startDate), endDate: day(CIRCUIT.endDate),
        rankingConfig: { countBestStages: null, minStagesForRanking: 0 },
        description: 'Ranking semanal em duplas e Super 8 individual. Histórico importado da planilha da arena.',
      },
    });

    // categorias (reaproveita as que já existem com o mesmo nome)
    const categoryIds = new Map();
    let categoriesCreated = 0;
    for (const sh of sheets) {
      let cat = await tx.category.findFirst({ where: { name: { equals: sh.categoryName, mode: 'insensitive' } } });
      if (!cat) {
        cat = await tx.category.create({
          data: {
            name: sh.categoryName, sport: SPORT, modality: sh.male ? 'MALE' : 'FEMALE',
            participantType: sh.superEight ? 'ROTATING' : 'FIXED_PAIR',
            ...(sh.superEight ? { groupSize: 8, minGroupSize: 4, maxGroupSize: 8 } : {}),
          },
        });
        categoriesCreated++;
      }
      categoryIds.set(sh.categoryName, cat);
      await tx.circuitCategory.create({ data: { circuitId: circuit.id, categoryId: cat.id } });
    }

    // tabelas de pontos: semanal para o circuito; Super 8 por categoria
    const weeklyRule = await tx.scoringRule.create({
      data: { name: 'Semanal (duplas)', circuitId: circuit.id, placements: WEEKLY_PLACEMENTS },
    });
    const ruleByCategory = new Map();
    for (const sh of sheets) {
      const cat = categoryIds.get(sh.categoryName);
      if (sh.superEight) {
        const r = await tx.scoringRule.create({
          data: { name: `Super 8 (${sh.categoryName.replace('Super 8 ', '')})`, circuitId: circuit.id, categoryId: cat.id, placements: superEightPlacements },
        });
        ruleByCategory.set(cat.id, r);
      } else ruleByCategory.set(cat.id, weeklyRule);
    }
    const snapshot = (r) => ({ id: r.id, name: r.name, placements: r.placements, participationPoints: 0, pointsPerWin: 0, rounding: 'NONE', minMatchesPlayed: 0 });

    // atletas: reaproveita pelo nome; liga cada um às categorias em que jogou
    // em lote: poucas idas ao banco (importante quando o banco está longe)
    const athleteIds = new Map();
    const existingAthletes = await tx.athlete.findMany({ select: { id: true, fullName: true } });
    const byLowerName = new Map(existingAthletes.map((a) => [a.fullName.toLowerCase(), a.id]));
    const missing = [...people].filter(([, p]) => !byLowerName.has(p.fullName.toLowerCase()));
    if (missing.length) {
      const created = await tx.athlete.createManyAndReturn({ data: missing.map(([, p]) => ({ fullName: p.fullName })), select: { id: true, fullName: true } });
      created.forEach((a) => byLowerName.set(a.fullName.toLowerCase(), a.id));
    }
    const athletesCreated = missing.length;
    for (const [key, p] of people) athleteIds.set(key, byLowerName.get(p.fullName.toLowerCase()));
    const athleteCategory = new Set();
    for (const st of sortedStages) for (const [catName, entries] of st.categories) for (const e of entries) athleteCategory.add(`${athleteIds.get(e.person)}|${categoryIds.get(catName).id}`);
    await tx.athleteCategory.createMany({
      data: [...athleteCategory].map((k) => { const [athleteId, categoryId] = k.split('|').map(Number); return { athleteId, categoryId }; }),
      skipDuplicates: true,
    });

    // etapas em ordem cronológica, recalculando o ranking a cada uma (gera a evolução)
    let pointsRows = 0;
    for (const st of sortedStages) {
      const stage = await tx.stage.create({
        data: {
          circuitId: circuit.id, name: st.name, date: day(st.date), status: 'FINISHED', format: 'GROUPS',
          notes: 'Resultado importado da planilha de ranking (sem placares dos jogos).',
        },
      });
      for (const [catName, entries] of st.categories) {
        const cat = categoryIds.get(catName);
        const rule = ruleByCategory.get(cat.id);
        const sc = await tx.stageCategory.create({
          data: {
            stageId: stage.id, categoryId: cat.id,
            // o resultado está por atleta (a planilha não registra as duplas)
            participantType: 'ROTATING',
            groupSize: cat.groupSize, minGroupSize: cat.minGroupSize, maxGroupSize: cat.maxGroupSize,
            qualifiersPerGroup: cat.qualifiersPerGroup, tiebreakers: cat.tiebreakers, standingPoints: cat.standingPoints,
            scoreFormat: cat.scoreFormat, scoringRuleId: rule.id,
            status: 'HOMOLOGATED', homologatedAt: day(st.date),
          },
        });
        const sorted = entries.sort((x, y) => x.placement - y.placement);
        const regs = await tx.registration.createManyAndReturn({
          data: sorted.map((e) => ({ stageCategoryId: sc.id, athleteId: athleteIds.get(e.person) })),
          select: { id: true, athleteId: true },
        });
        const regByAthlete = new Map(regs.map((r) => [r.athleteId, r.id]));
        await tx.athleteStagePoints.createMany({
          data: sorted.map((e) => {
            const athleteId = athleteIds.get(e.person);
            return {
              athleteId, stageCategoryId: sc.id, registrationId: regByAthlete.get(athleteId), circuitId: circuit.id, categoryId: cat.id,
              placement: e.placement, placementPoints: e.points, participationPoints: 0, winPoints: 0,
              totalPoints: e.points, wins: 0, losses: 0, scoringSnapshot: snapshot(rule), homologatedAt: day(st.date),
            };
          }),
        });
        pointsRows += sorted.length;
        await recomputeRanking(tx, circuit.id, cat.id, { historyStageId: stage.id });
      }
    }

    await tx.auditLog.create({
      data: {
        arenaId: arena.id, action: 'IMPORT', entity: 'Circuit', entityId: String(circuit.id),
        summary: `Ranking importado da planilha: ${sheets.length} categorias, ${sortedStages.length} etapas, ${people.size} atletas`,
        details: { file: file.split(/[\\/]/).pop(), replaced: Boolean(existing) },
      },
    });

    return { circuit, categoriesCreated, athletesCreated, pointsRows };
  }, { timeout: 900000, maxWait: 20000 });

  console.log(`\nImportado no circuito "${result.circuit.name}" (id ${result.circuit.id}).`);
  console.log(`  categorias novas: ${result.categoriesCreated} | atletas novos: ${result.athletesCreated} | resultados gravados: ${result.pointsRows}`);

  // --- conferência: ranking do sistema x planilha --------------------------------
  console.log('\nConferência com a planilha (total por atleta):');
  let diffs = 0;
  for (const sh of sheets) {
    const cat = await db.category.findFirst({ where: { name: sh.categoryName } });
    const ranking = await db.ranking.findMany({ where: { circuitId: result.circuit.id, categoryId: cat.id }, include: { athlete: true } });
    const byName = new Map(ranking.map((r) => [norm(r.athlete.fullName), r]));
    for (const a of sh.athletes) {
      const canonical = norm(people.get(norm(ALIASES[a.sheetName] || a.sheetName)).fullName);
      const expected = a.results.reduce((s, r) => s + r.points, 0);
      const got = byName.get(canonical)?.totalPoints ?? 0;
      if (expected !== got) { diffs++; console.log(`  ! ${sh.categoryName}: ${a.sheetName} planilha ${expected} x sistema ${got}`); }
    }
  }
  console.log(diffs ? `  ${diffs} diferença(s).` : '  Todos os totais batem com a planilha.');
}

main()
  .catch((e) => { console.error('\nErro:', e.message || e.code || e.name || e); if (!e.message) console.error(e); process.exitCode = 1; })
  .finally(() => prisma.$disconnect());
