import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Download, Share2 } from 'lucide-react';
import { publicApi } from '../../lib/api.js';
import { useArena, useLoad, useToast } from '../../lib/context.jsx';
import { dateBR, setsText } from '../../lib/format.js';
import { Spinner, ErrorBox, Avatar, Modal, Select, Field } from '../../components/ui.jsx';
import { AthleteStory, Preview, exportPng } from '../../components/ShareCards.jsx';

const names = (side) => side.map((r) => r?.label).join(' + ');

/** Evolução da posição no ranking (quanto mais alto no gráfico, melhor) */
function Evolution({ points }) {
  if (points.length < 2) return <p className="text-sm text-muted">O gráfico aparece a partir da segunda etapa.</p>;
  const w = 560;
  const h = 160;
  const pad = 28;
  const max = Math.max(...points.map((p) => p.position || 1));
  const x = (i) => pad + (i * (w - pad * 2)) / (points.length - 1);
  const y = (pos) => pad + ((pos - 1) / Math.max(1, max - 1)) * (h - pad * 2);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${x(i)},${y(p.position || max)}`).join(' ');
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full" role="img" aria-label={`Posição no ranking: ${points.map((p) => `${p.position || '–'}º após ${p.stage.name}`).join(', ')}`}>
      <path d={path} fill="none" stroke="var(--arena-primary)" strokeWidth="3" strokeLinejoin="round" />
      {points.map((p, i) => (
        <g key={i}>
          <circle cx={x(i)} cy={y(p.position || max)} r="6" fill="var(--arena-secondary)" />
          <text x={x(i)} y={y(p.position || max) - 12} textAnchor="middle" className="fill-ink font-display text-[13px] font-bold">
            {p.position ? `${p.position}º` : '–'}
          </text>
          <text x={x(i)} y={h - 4} textAnchor="middle" className="fill-muted text-[11px]">
            {dateBR(p.stage.date).slice(0, 5)}
          </text>
        </g>
      ))}
    </svg>
  );
}

export default function AthletePage() {
  const { id } = useParams();
  const { arena } = useArena();
  const data = useLoad(() => publicApi.get(`/public/athletes/${id}`).then((r) => r.data), [id]);
  const [sharing, setSharing] = useState(false);
  if (data.loading) return <Spinner />;
  if (data.error)
    return (
      <div className="mx-auto max-w-6xl p-4">
        <ErrorBox message={data.error} onRetry={data.reload} />
      </div>
    );
  const { athlete, rankings, stageResults, rankingEvolution, record, matches } = data.data;
  const main = rankings.find((r) => r.circuit.status === 'ACTIVE') || rankings[0];
  const evo = main ? rankingEvolution.filter((e) => e.circuitId === main.circuitId && e.categoryId === main.categoryId) : [];
  const winRate = record.played ? Math.round((record.wins / record.played) * 100) : 0;

  return (
    <>
      <section className="court-lines bg-ink text-white">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-8 pb-10 sm:flex-row sm:items-end">
          <Avatar name={athlete.fullName} src={athlete.photoUrl} size={112} ring="var(--arena-secondary)" />
          <div className="min-w-0 flex-1">
            <h1 className="h-display text-3xl sm:text-4xl">{athlete.fullName}</h1>
            {athlete.nickname && <p className="text-white/70">“{athlete.nickname}”</p>}
            <p className="mt-2 text-sm text-white/60">{athlete.categories.map((c) => c.name).join(' · ')}</p>
          </div>
          <button type="button" className="btn-brand min-h-11 self-start sm:self-auto" onClick={() => setSharing(true)}>
            <Share2 className="size-4" /> Gerar story
          </button>
        </div>
        <div className="mx-auto grid max-w-6xl grid-cols-2 gap-px bg-white/10 sm:grid-cols-4">
          {[
            [main?.position ? `${main.position}º` : '–', main ? `no ranking ${main.category.name}` : 'no ranking'],
            [main?.totalPoints ?? 0, 'pontos'],
            [`${record.wins}-${record.losses}`, 'vitórias e derrotas'],
            [`${winRate}%`, 'aproveitamento'],
          ].map(([v, l]) => (
            <div key={l} className="bg-ink px-4 py-4">
              <p className="font-display text-2xl font-extrabold text-brand-2 tabular-nums">{v}</p>
              <p className="text-xs text-white/60">{l}</p>
            </div>
          ))}
        </div>
      </section>

      <div className="mx-auto grid max-w-6xl gap-8 px-4 py-8 lg:grid-cols-2">
        <section aria-labelledby="evo">
          <h2 id="evo" className="h-display mb-3 text-xl">
            Evolução no ranking
          </h2>
          <div className="card p-4">
            <Evolution points={evo} />
          </div>
          <h2 className="h-display mt-8 mb-3 text-xl">Etapas disputadas</h2>
          {stageResults.length === 0 ? (
            <p className="text-sm text-muted">Nenhuma etapa homologada ainda.</p>
          ) : (
            <ul className="card divide-y divide-line/60">
              {stageResults.map((s, i) => (
                <li key={i}>
                  <Link to={`/etapas/${s.stage.id}`} className="flex items-center gap-4 px-4 py-3 hover:bg-sand">
                    <span className="w-10 font-display text-xl font-extrabold text-brand">{s.placement}º</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-semibold">{s.stage.name}</p>
                      <p className="text-xs text-muted">
                        {s.category} · {dateBR(s.stage.date)} · {s.wins}V {s.losses}D
                      </p>
                    </div>
                    <span className="font-display font-bold tabular-nums">+{s.points}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section aria-labelledby="jogos">
          <h2 id="jogos" className="h-display mb-3 text-xl">
            Jogos
          </h2>
          {matches.length === 0 ? (
            <p className="text-sm text-muted">Nenhum jogo encerrado ainda.</p>
          ) : (
            <ul className="card divide-y divide-line/60">
              {matches.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3 text-sm">
                  <span className={`flex size-8 shrink-0 items-center justify-center rounded-full font-display text-xs font-bold ${m.won ? 'bg-brand text-white' : 'bg-sand-2 text-ink'}`}>
                    {m.won ? 'V' : 'D'}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs text-muted">
                      {m.stage.name} · {m.category}
                      {m.group ? ` · Grupo ${m.group}` : ''}
                    </p>
                    <p className="truncate">contra {names(m.opponents)}</p>
                  </div>
                  <span className="font-display font-bold tabular-nums">
                    {m.result?.walkover ? 'W.O.' : setsText(m.mySideKey === 'A' ? m.result : flip(m.result))}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {sharing && <ShareModal arena={arena} data={data.data} main={main} onClose={() => setSharing(false)} />}
    </>
  );
}

// placar sempre do ponto de vista do atleta
const flip = (r) => (r ? { ...r, sets: (r.sets || []).map((s) => ({ a: s.b, b: s.a })) } : r);

function ShareModal({ arena, data, main, onClose }) {
  const toast = useToast();
  const ref = useRef(null);
  const { athlete, stageResults, record } = data;
  const options = [
    main && { key: 'rank', label: `Posição no ranking ${main.category.name}` },
    ...stageResults.slice(0, 5).map((s, i) => ({ key: `stage-${i}`, label: `${s.placement}º lugar · ${s.stage.name}` })),
  ].filter(Boolean);
  const [choice, setChoice] = useState(options[0]?.key || 'rank');
  let story;
  if (choice.startsWith('stage-')) {
    const s = stageResults[Number(choice.split('-')[1])];
    story = {
      headline: s.placement === 1 ? 'Campeão' : `${s.placement}º lugar`,
      subtitle: `${s.stage.name} · ${s.category}`,
      stats: [
        { label: 'vitórias', value: s.wins },
        { label: 'pontos', value: `+${s.points}` },
      ],
    };
  } else {
    story = {
      headline: main?.position ? `${main.position}º no ranking` : 'No ranking',
      subtitle: main ? `${main.circuit.name} · ${main.category.name}` : arena.name,
      stats: [
        { label: 'pontos', value: main?.totalPoints ?? 0 },
        { label: 'vitórias', value: record.wins },
      ],
    };
  }
  return (
    <Modal
      open
      onClose={onClose}
      title="Story para o Instagram"
      size="lg"
      footer={
        <button
          type="button"
          className="btn-brand"
          onClick={async () => {
            try {
              await exportPng(ref.current, `${athlete.fullName.replace(/\s+/g, '-').toLowerCase()}-story.png`);
            } catch {
              toast.error('Não foi possível gerar a imagem. Tente de novo.');
            }
          }}
        >
          <Download className="size-4" /> Baixar imagem
        </button>
      }
    >
      <div className="flex flex-col gap-5 sm:flex-row">
        <div className="flex-1">
          {options.length > 1 && (
            <Field label="O que mostrar">
              <Select value={choice} onChange={(e) => setChoice(e.target.value)}>
                {options.map((o) => (
                  <option key={o.key} value={o.key}>
                    {o.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <p className="mt-4 text-sm text-muted">Baixe e poste nos stories marcando a arena. A imagem já sai no tamanho certo (1080×1920).</p>
        </div>
        <Preview format="story" scale={0.22}>
          <AthleteStory ref={ref} arena={arena} athlete={athlete} {...story} />
        </Preview>
      </div>
    </Modal>
  );
}
