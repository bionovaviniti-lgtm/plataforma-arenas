import { useState } from 'react';
import { Award, FileSpreadsheet, RotateCcw, Save } from 'lucide-react';
import { api, download } from '../../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../../lib/context.jsx';
import { Spinner, ErrorBox, Empty, AsyncButton, Badge, Modal, Field, Input } from '../../../components/ui.jsx';

export default function Final({ board, canManage, onChange }) {
  const toast = useToast();
  const { can } = useAuth();
  const sc = board.stageCategory;
  const data = useLoad(() => api.get(`/admin/stage-categories/${sc.id}/final-standings`).then((r) => r.data), [sc.id, sc.status, board.matches]);
  const [edits, setEdits] = useState({});
  const [reopen, setReopen] = useState(null);

  if (data.loading) return <Spinner />;
  if (data.error) return <ErrorBox message={data.error} onRetry={data.reload} />;
  const f = data.data;
  const homologated = f.status === 'HOMOLOGATED';

  const saveOverrides = async () => {
    const current = Object.fromEntries((sc.placementOverrides || []).map((o) => [o.registrationId, o.placement]));
    const merged = { ...current, ...Object.fromEntries(Object.entries(edits).map(([k, v]) => [k, v === '' ? null : Number(v)])) };
    const overrides = Object.entries(merged)
      .filter(([, v]) => v)
      .map(([registrationId, placement]) => ({ registrationId: Number(registrationId), placement }));
    try {
      await api.put(`/admin/stage-categories/${sc.id}/placement-overrides`, { overrides });
      toast.success('Classificação ajustada');
      setEdits({});
      onChange();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
        <div>
          <p className="font-display text-base font-bold">{homologated ? 'Etapa homologada' : f.ready ? 'Pronta para homologar' : 'Ainda em disputa'}</p>
          <p className="text-sm text-muted">
            {homologated
              ? 'Os pontos foram somados ao ranking com a tabela vigente na homologação. Correções de placar recalculam tudo automaticamente.'
              : f.ready
                ? 'Confira a classificação. Ao homologar, os pontos vão para o ranking do circuito.'
                : `${f.pending} partida(s) sem resultado.`}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <AsyncButton className="btn-ghost" onClick={() => download(`/admin/exports/stage-categories/${sc.id}`, `etapa-${sc.id}.xlsx`).catch(toast.fromError)}>
            <FileSpreadsheet className="size-4" /> Excel
          </AsyncButton>
          {homologated && can('ADMIN') && (
            <button type="button" className="btn-ghost" onClick={() => setReopen('')}>
              <RotateCcw className="size-4" /> Reabrir
            </button>
          )}
          {!homologated && canManage && (
            <AsyncButton
              className="btn-brand"
              disabled={!f.ready}
              confirm="Homologar e enviar os pontos para o ranking?"
              onClick={async () => {
                try {
                  await api.post(`/admin/stage-categories/${sc.id}/homologate`);
                  toast.success('Etapa homologada e ranking atualizado');
                  onChange();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              <Award className="size-4" /> Homologar
            </AsyncButton>
          )}
        </div>
      </div>

      {!f.ready ? (
        <Empty title="Classificação final ainda indisponível">Ela aparece quando todas as partidas tiverem resultado.</Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th className="w-24">Colocação</th>
                <th>Participante</th>
                <th className="text-center">V</th>
                <th className="text-center">D</th>
                <th className="text-center">Pontos no ranking</th>
                {canManage && <th className="w-32">Ajuste manual</th>}
              </tr>
            </thead>
            <tbody>
              {f.placements.map((p) => (
                <tr key={p.registration.id}>
                  <td>
                    <span className="font-display text-lg font-bold">{p.placement}º</span>
                    {p.overridden && <Badge tone="yellow">ajustado</Badge>}
                  </td>
                  <td className="font-semibold">{p.registration.label}</td>
                  <td className="text-center tabular-nums">{p.wins}</td>
                  <td className="text-center tabular-nums">{p.losses}</td>
                  <td className="text-center tabular-nums">{p.points ?? '—'}</td>
                  {canManage && (
                    <td>
                      <input
                        className="input min-h-8 w-20 px-2 text-center"
                        inputMode="numeric"
                        placeholder="—"
                        aria-label={`Colocação manual de ${p.registration.label}`}
                        defaultValue={p.overridden ? p.placement : ''}
                        onChange={(e) => setEdits({ ...edits, [p.registration.id]: e.target.value.replace(/\D/g, '') })}
                      />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {canManage && Object.keys(edits).length > 0 && (
            <div className="flex justify-end border-t border-line p-3">
              <AsyncButton onClick={saveOverrides}>
                <Save className="size-4" /> Salvar ajustes
              </AsyncButton>
            </div>
          )}
        </div>
      )}

      <Modal
        open={reopen !== null}
        onClose={() => setReopen(null)}
        title="Reabrir homologação"
        size="sm"
        footer={
          <AsyncButton
            className="btn-danger"
            disabled={!reopen?.trim()}
            onClick={async () => {
              try {
                await api.post(`/admin/stage-categories/${sc.id}/reopen`, { reason: reopen });
                toast.success('Homologação reaberta: pontos retirados do ranking');
                setReopen(null);
                onChange();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Reabrir
          </AsyncButton>
        }
      >
        <p className="mb-3 text-sm text-muted">Os pontos desta categoria saem do ranking até você homologar de novo.</p>
        <Field label="Motivo">
          <Input value={reopen || ''} onChange={(e) => setReopen(e.target.value)} />
        </Field>
      </Modal>
    </div>
  );
}
