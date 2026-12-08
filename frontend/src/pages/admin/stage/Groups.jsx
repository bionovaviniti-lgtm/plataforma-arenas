import { useState } from 'react';
import { Shuffle, Sparkles, CheckCircle2, Undo2 } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { useToast } from '../../../lib/context.jsx';
import { MATCH_STATUS, setsText } from '../../../lib/format.js';
import { Empty, Field, Input, Select, AsyncButton, Badge } from '../../../components/ui.jsx';

const label = (side) => side.map((r) => r.label).join(' + ');

export function StandingsTable({ group, unit = 'games', compact }) {
  return (
    <div className="overflow-x-auto">
      <table className="table-base">
        <thead>
          <tr>
            <th className="w-8">#</th>
            <th>Participante</th>
            <th className="text-center">J</th>
            <th className="text-center">V</th>
            <th className="text-center">D</th>
            {!compact && <th className="text-center">Pts</th>}
            <th className="text-center">Sets</th>
            <th className="text-center">{unit === 'pontos' ? 'Pontos' : 'Games'}</th>
            <th className="text-center">Saldo</th>
            {!compact && <th className="text-center">%</th>}
          </tr>
        </thead>
        <tbody>
          {group.standings.map((s) => (
            <tr key={s.registration?.id}>
              <td className="font-display font-bold">{s.position}</td>
              <td className="font-semibold">{s.registration?.label}</td>
              <td className="text-center tabular-nums">{s.played}</td>
              <td className="text-center font-semibold tabular-nums">{s.wins}</td>
              <td className="text-center tabular-nums">{s.losses}</td>
              {!compact && <td className="text-center tabular-nums">{s.points}</td>}
              <td className="text-center tabular-nums">
                {s.setsWon}-{s.setsLost}
              </td>
              <td className="text-center tabular-nums">
                {s.gamesWon}-{s.gamesLost}
              </td>
              <td className="text-center tabular-nums">{s.gameDiff > 0 ? `+${s.gameDiff}` : s.gameDiff}</td>
              {!compact && <td className="text-center tabular-nums">{s.winRate}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function MatchRow({ match, onResult, canScore }) {
  const done = Boolean(match.result);
  return (
    <li className="flex flex-wrap items-center gap-3 px-4 py-2.5 text-sm">
      <span className="w-20 shrink-0 text-xs text-muted">{match.roundName}</span>
      <div className="min-w-0 flex-1">
        <p className={match.winnerSide === 'A' ? 'font-bold' : ''}>{label(match.sideA)}</p>
        <p className={match.winnerSide === 'B' ? 'font-bold' : ''}>{label(match.sideB)}</p>
      </div>
      <span className="font-display font-bold tabular-nums">{done ? setsText(match.result) : ''}</span>
      {!done && <Badge tone={match.status === 'IN_PROGRESS' ? 'yellow' : 'gray'}>{MATCH_STATUS[match.status]}</Badge>}
      {canScore && (
        <button type="button" className={done ? 'btn-ghost btn-sm' : 'btn-brand btn-sm'} onClick={() => onResult(match)}>
          {done ? 'Corrigir' : 'Lançar placar'}
        </button>
      )}
    </li>
  );
}

export default function Groups({ board, canManage, canScore, onChange, onResult, unit }) {
  const toast = useToast();
  const sc = board.stageCategory;
  const [mode, setMode] = useState('RANDOM');
  const [groupSize, setGroupSize] = useState('');
  const [preview, setPreview] = useState(null);

  if (sc.stage.format === 'KNOCKOUT') {
    return <Empty title="Etapa só com mata-mata">Esta etapa não tem fase de grupos. Gere a chave na aba Mata-mata.</Empty>;
  }

  const runPreview = async (seed) => {
    try {
      const { data } = await api.post(`/admin/stage-categories/${sc.id}/groups/preview`, {
        mode, ...(groupSize ? { groupSize: Number(groupSize) } : {}), ...(seed ? { seed } : {}),
      });
      setPreview({ ...data, groups: data.groups.map((g) => ({ ...g, participants: [...g.participants] })) });
    } catch (err) {
      toast.fromError(err);
    }
  };

  const move = (participantId, from, to) => {
    const groups = preview.groups.map((g) => ({ ...g, participants: [...g.participants] }));
    const p = groups[from].participants.find((x) => x.id === participantId);
    groups[from].participants = groups[from].participants.filter((x) => x.id !== participantId);
    groups[to].participants.push(p);
    setPreview({ ...preview, groups });
  };

  if (sc.status === 'REGISTRATION') {
    if (!canManage) return <Empty title="Grupos ainda não gerados">O organizador gera os grupos quando as inscrições fecharem.</Empty>;
    return (
      <div className="flex flex-col gap-5">
        <div className="card flex flex-wrap items-end gap-3 p-4">
          <Field label="Como montar os grupos" className="min-w-56">
            <Select value={mode} onChange={(e) => setMode(e.target.value)}>
              <option value="RANDOM">Sorteio</option>
              <option value="SEEDED">Cabeças de chave (ranking e seeds)</option>
            </Select>
          </Field>
          <Field label="Tamanho do grupo" hint={`Padrão: ${sc.groupSize}`} className="w-36">
            <Input type="number" min={sc.minGroupSize} max={sc.maxGroupSize} value={groupSize} onChange={(e) => setGroupSize(e.target.value)} placeholder={String(sc.groupSize)} />
          </Field>
          <AsyncButton onClick={() => runPreview()} disabled={board.registrations.length < 2}>
            <Sparkles className="size-4" /> Gerar prévia
          </AsyncButton>
          {preview && (
            <AsyncButton className="btn-ghost" onClick={() => runPreview(Math.floor(Math.random() * 1e9))}>
              <Shuffle className="size-4" /> Sortear de novo
            </AsyncButton>
          )}
        </div>
        {preview && (
          <>
            <p className="text-sm text-muted">
              Prévia: nada foi gravado ainda. Mova participantes entre grupos se precisar e depois confirme.
            </p>
            <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              {preview.groups.map((g, gi) => (
                <div key={g.name} className="card p-4">
                  <div className="mb-2 flex items-center justify-between">
                    <h4 className="font-display text-base font-bold">Grupo {g.name}</h4>
                    <span className="text-xs text-muted">{g.participants.length} participantes</span>
                  </div>
                  <ul className="flex flex-col gap-1.5">
                    {g.participants.map((p) => (
                      <li key={p.id} className="flex items-center gap-2 text-sm">
                        <span className="min-w-0 flex-1 truncate">
                          {p.label}
                          {p.seed ? <span className="ml-1 text-xs text-brand-2">#{p.seed}</span> : null}
                        </span>
                        <select
                          className="input min-h-8 w-24 px-2 text-xs"
                          value={gi}
                          onChange={(e) => move(p.id, gi, Number(e.target.value))}
                          aria-label={`Mover ${p.label} para outro grupo`}
                        >
                          {preview.groups.map((x, xi) => (
                            <option key={x.name} value={xi}>
                              Grupo {x.name}
                            </option>
                          ))}
                        </select>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="flex justify-end">
              <AsyncButton
                className="btn-brand"
                onClick={async () => {
                  try {
                    const { data } = await api.post(`/admin/stage-categories/${sc.id}/groups/confirm`, {
                      groups: preview.groups.map((g) => g.participants.map((p) => p.id)),
                    });
                    toast.success(`${data.groups} grupos e ${data.matches} partidas criados`);
                    setPreview(null);
                    onChange();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                <CheckCircle2 className="size-4" /> Confirmar grupos e gerar jogos
              </AsyncButton>
            </div>
          </>
        )}
      </div>
    );
  }

  const groupMatches = (gid) => board.matches.filter((m) => m.groupId === gid);
  const anyResult = board.matches.some((m) => m.result);
  return (
    <div className="flex flex-col gap-6">
      {canManage && sc.status === 'GROUPS_CONFIRMED' && !anyResult && (
        <div className="flex justify-end">
          <AsyncButton
            className="btn-ghost"
            confirm="Desfazer os grupos e apagar as partidas? Só é possível porque nenhum placar foi lançado."
            onClick={async () => {
              try {
                await api.delete(`/admin/stage-categories/${sc.id}/groups`);
                toast.success('Grupos desfeitos');
                onChange();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            <Undo2 className="size-4" /> Desfazer grupos
          </AsyncButton>
        </div>
      )}
      {board.groups.map((g) => (
        <section key={g.id} className="card overflow-hidden">
          <div className="flex items-center justify-between bg-ink px-4 py-3 text-white">
            <h4 className="font-display text-base font-bold">Grupo {g.name}</h4>
            <span className="text-xs text-white/70">
              {groupMatches(g.id).filter((m) => m.result).length} de {groupMatches(g.id).length} jogos
            </span>
          </div>
          <StandingsTable group={g} unit={unit} />
          <ul className="divide-y divide-line border-t border-line bg-sand/40">
            {groupMatches(g.id).map((m) => (
              <MatchRow key={m.id} match={m} canScore={canScore} onResult={onResult} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
