import { useState } from 'react';
import { Eye, CheckCircle2, Undo2 } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { useToast } from '../../../lib/context.jsx';
import Bracket from '../../../components/Bracket.jsx';
import { Empty, AsyncButton } from '../../../components/ui.jsx';

export default function Knockout({ board, canManage, canScore, onChange, onResult }) {
  const toast = useToast();
  const sc = board.stageCategory;
  const [preview, setPreview] = useState(null);
  const ko = board.matches.filter((m) => m.phase === 'KNOCKOUT');

  if (sc.participantType === 'ROTATING') return <Empty title="Sem mata-mata">Em duplas rotativas a classificação final vem dos grupos.</Empty>;
  if (sc.stage.format === 'GROUPS') return <Empty title="Sem mata-mata">Esta etapa é disputada só em grupos.</Empty>;

  if (!ko.length) {
    const ready = sc.stage.format === 'KNOCKOUT' ? sc.status === 'REGISTRATION' : sc.status === 'GROUPS_CONFIRMED';
    if (!canManage) return <Empty title="Chave ainda não gerada">A chave sai quando a fase de grupos terminar.</Empty>;
    return (
      <div className="flex flex-col gap-5">
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <p className="text-sm text-muted">
            {sc.stage.format === 'KNOCKOUT'
              ? 'A chave usa os cabeças de chave e o ranking do circuito. Quem fica sem adversário avança direto.'
              : `Classificam ${sc.qualifiersPerGroup} por grupo. Os primeiros enfrentam os segundos e o sistema evita dois do mesmo grupo na primeira rodada.`}
          </p>
          <AsyncButton
            disabled={!ready}
            onClick={async () => {
              try {
                setPreview((await api.get(`/admin/stage-categories/${sc.id}/knockout/preview`)).data);
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            <Eye className="size-4" /> Ver prévia da chave
          </AsyncButton>
        </div>
        {preview && (
          <>
            <div className="card p-4">
              <h4 className="mb-2 font-display text-sm font-bold">Classificados ({preview.qualifiers.length})</h4>
              <ol className="grid gap-1 text-sm sm:grid-cols-2">
                {preview.qualifiers.map((q) => (
                  <li key={q.registrationId}>
                    <span className="font-display font-bold text-brand-2">{q.seed}.</span> {q.label}
                    {q.position ? <span className="text-xs text-muted"> · {q.position}º do grupo</span> : null}
                  </li>
                ))}
              </ol>
            </div>
            <Bracket
              matches={preview.matches.map((m, i) => ({
                id: `p${i}`, phase: 'KNOCKOUT', round: m.round, bracketPosition: m.position, roundName: m.roundName, isBye: m.isBye,
                winnerSide: m.isBye ? m.winnerSide : null,
                sideA: m.sideALabel ? [{ label: m.sideALabel }] : [], sideB: m.sideBLabel ? [{ label: m.sideBLabel }] : [],
              }))}
            />
            <div className="flex justify-end">
              <AsyncButton
                className="btn-brand"
                onClick={async () => {
                  try {
                    await api.post(`/admin/stage-categories/${sc.id}/knockout/confirm`);
                    toast.success('Chave do mata-mata criada');
                    setPreview(null);
                    onChange();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                <CheckCircle2 className="size-4" /> Confirmar chave
              </AsyncButton>
            </div>
          </>
        )}
      </div>
    );
  }

  const anyResult = ko.some((m) => m.result);
  return (
    <div className="flex flex-col gap-4">
      {canManage && sc.status === 'KNOCKOUT_CONFIRMED' && !anyResult && (
        <div className="flex justify-end">
          <AsyncButton
            className="btn-ghost"
            confirm="Desfazer a chave do mata-mata?"
            onClick={async () => {
              try {
                await api.delete(`/admin/stage-categories/${sc.id}/knockout`);
                toast.success('Chave desfeita');
                onChange();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            <Undo2 className="size-4" /> Desfazer chave
          </AsyncButton>
        </div>
      )}
      <p className="text-sm text-muted">{canScore ? 'Clique num jogo para lançar ou corrigir o placar.' : ''}</p>
      <Bracket matches={board.matches} onSelect={canScore ? onResult : undefined} />
    </div>
  );
}
