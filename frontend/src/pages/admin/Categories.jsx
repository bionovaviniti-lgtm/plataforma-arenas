import { useState } from 'react';
import { Plus, Pencil, ArrowUp, ArrowDown, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { SPORTS, MODALITIES, TIEBREAKERS, scoreUnit } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, Badge, AsyncButton } from '../../components/ui.jsx';

export const DEFAULT_FORMATS = {
  BEACH_TENNIS: { unit: 'GAMES', setsToWin: 1, target: 6, winBy: 1 },
  BEACH_VOLLEYBALL: { unit: 'POINTS', setsToWin: 2, target: 21, lastSetTarget: 15, winBy: 2 },
  FOOTVOLLEY: { unit: 'POINTS', setsToWin: 1, target: 18, winBy: 2 },
};

const blank = (sport = 'BEACH_TENNIS') => ({
  name: '', description: '', sport, modality: 'OPEN', participantType: 'FIXED_PAIR', rules: '',
  minParticipants: 3, maxParticipants: '', groupSize: 4, minGroupSize: 3, maxGroupSize: 5, qualifiersPerGroup: 2,
  tiebreakers: ['WINS', 'SET_DIFF', 'GAME_DIFF', 'HEAD_TO_HEAD'], standingPoints: { win: 1, loss: 0 },
  scoreFormat: DEFAULT_FORMATS[sport], active: true,
});

export function formatText(f) {
  if (!f) return '';
  const sets = f.setsToWin === 1 ? 'Set único' : `Melhor de ${f.setsToWin * 2 - 1}`;
  return `${sets} até ${f.target} ${scoreUnit(f)}${f.lastSetTarget && f.setsToWin > 1 ? ` (decisivo até ${f.lastSetTarget})` : ''}`;
}

export default function Categories() {
  const toast = useToast();
  const { arena } = useAuth();
  const sports = arena.sports || ['BEACH_TENNIS'];
  const { data, loading, error, reload } = useLoad(() => api.get('/admin/categories').then((r) => r.data), []);
  const [form, setForm] = useState(null);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const save = async () => {
    const { id, _count, createdAt, updatedAt, arenaId, ...rest } = form;
    const body = {
      ...rest,
      minParticipants: Number(rest.minParticipants), maxParticipants: rest.maxParticipants ? Number(rest.maxParticipants) : null,
      groupSize: Number(rest.groupSize), minGroupSize: Number(rest.minGroupSize), maxGroupSize: Number(rest.maxGroupSize),
      qualifiersPerGroup: Number(rest.qualifiersPerGroup),
      standingPoints: { win: Number(rest.standingPoints.win), loss: Number(rest.standingPoints.loss) },
      scoreFormat: {
        unit: rest.scoreFormat.unit, setsToWin: Number(rest.scoreFormat.setsToWin), target: Number(rest.scoreFormat.target),
        winBy: Number(rest.scoreFormat.winBy), lastSetTarget: rest.scoreFormat.lastSetTarget ? Number(rest.scoreFormat.lastSetTarget) : null,
      },
    };
    try {
      if (id) await api.put(`/admin/categories/${id}`, body);
      else await api.post('/admin/categories', body);
      toast.success('Categoria salva');
      setForm(null);
      reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  const moveTb = (i, dir) => {
    const list = [...form.tiebreakers];
    [list[i], list[i + dir]] = [list[i + dir], list[i]];
    setForm({ ...form, tiebreakers: list });
  };
  const sf = form?.scoreFormat || {};

  return (
    <>
      <PageHeader
        title="Categorias"
        subtitle="Cada categoria tem esporte, formato de placar, regras de grupo e critérios de desempate próprios."
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm(blank(sports[0]))}>
            <Plus className="size-4" /> Nova categoria
          </button>
        }
      />
      {data.length === 0 ? (
        <Empty title="Nenhuma categoria" action={<button className="btn-primary" type="button" onClick={() => setForm(blank(sports[0]))}>Criar categoria</button>}>
          Exemplos: Masculino B, Feminino A, Mista Iniciante, Futevôlei Open.
        </Empty>
      ) : (
        <div className="card overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Categoria</th>
                <th>Esporte</th>
                <th>Formato</th>
                <th>Grupos</th>
                <th>Placar</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {data.map((c) => (
                <tr key={c.id}>
                  <td>
                    <p className="font-semibold">{c.name}</p>
                    <p className="text-xs text-muted">{MODALITIES[c.modality]}{!c.active && ' · inativa'}</p>
                  </td>
                  <td>{SPORTS[c.sport]}</td>
                  <td>{c.participantType === 'ROTATING' ? <Badge tone="yellow">Duplas rotativas</Badge> : 'Duplas fixas'}</td>
                  <td className="text-muted">
                    {c.groupSize} por grupo · {c.qualifiersPerGroup} classificam
                  </td>
                  <td className="text-muted">{formatText(c.scoreFormat)}</td>
                  <td className="text-right">
                    <button type="button" className="btn-ghost btn-sm" onClick={() => setForm({ ...c, maxParticipants: c.maxParticipants || '', description: c.description || '', rules: c.rules || '' })}>
                      <Pencil className="size-3.5" /> Editar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? `Editar ${form.name}` : 'Nova categoria'}
        size="lg"
        footer={
          <>
            {form?.id && (
              <AsyncButton
                className="btn-ghost mr-auto text-red-700"
                confirm="Excluir esta categoria? Só é possível se ela nunca foi usada em etapas."
                onClick={async () => {
                  try {
                    await api.delete(`/admin/categories/${form.id}`);
                    toast.success('Categoria excluída');
                    setForm(null);
                    reload();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                <Trash2 className="size-4" /> Excluir
              </AsyncButton>
            )}
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={save} disabled={!form?.name}>
              Salvar categoria
            </AsyncButton>
          </>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Masculino B" />
            </Field>
            <Field label="Esporte">
              <Select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value, scoreFormat: DEFAULT_FORMATS[e.target.value] })}>
                {sports.map((s) => (
                  <option key={s} value={s}>
                    {SPORTS[s]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Modalidade">
              <Select value={form.modality} onChange={(e) => setForm({ ...form, modality: e.target.value })}>
                {Object.entries(MODALITIES).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Formato das duplas" hint={form.participantType === 'ROTATING' ? 'Cada atleta joga ao lado de todos do grupo (grupos de 4, 5, 8 ou 9).' : 'Cada inscrição é uma dupla.'}>
              <Select value={form.participantType} onChange={(e) => setForm({ ...form, participantType: e.target.value })}>
                <option value="FIXED_PAIR">Duplas fixas</option>
                <option value="ROTATING">Duplas rotativas</option>
              </Select>
            </Field>

            <fieldset className="grid gap-3 rounded-2xl bg-sand p-4 sm:col-span-2 sm:grid-cols-4">
              <legend className="label px-1">Placar ({SPORTS[form.sport]})</legend>
              <Field label="Contagem">
                <Select value={sf.unit} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, unit: e.target.value } })}>
                  <option value="GAMES">Games</option>
                  <option value="POINTS">Pontos</option>
                </Select>
              </Field>
              <Field label="Sets">
                <Select value={sf.setsToWin} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, setsToWin: Number(e.target.value) } })}>
                  <option value={1}>Set único</option>
                  <option value={2}>Melhor de 3</option>
                  <option value={3}>Melhor de 5</option>
                </Select>
              </Field>
              <Field label={`Set até (${scoreUnit(sf)})`}>
                <Input type="number" min="1" value={sf.target} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, target: e.target.value } })} />
              </Field>
              <Field label="Vantagem mínima">
                <Input type="number" min="1" max="2" value={sf.winBy} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, winBy: e.target.value } })} />
              </Field>
              {sf.setsToWin > 1 && (
                <Field label="Set decisivo até" hint="Ex.: 15 no vôlei, 10 no super tie-break">
                  <Input type="number" min="1" value={sf.lastSetTarget || ''} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, lastSetTarget: e.target.value } })} />
                </Field>
              )}
            </fieldset>

            <Field label="Tamanho alvo do grupo">
              <Input type="number" min="2" max="12" value={form.groupSize} onChange={(e) => setForm({ ...form, groupSize: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mínimo por grupo">
                <Input type="number" min="2" value={form.minGroupSize} onChange={(e) => setForm({ ...form, minGroupSize: e.target.value })} />
              </Field>
              <Field label="Máximo por grupo">
                <Input type="number" min="2" value={form.maxGroupSize} onChange={(e) => setForm({ ...form, maxGroupSize: e.target.value })} />
              </Field>
            </div>
            <Field label="Classificados por grupo para o mata-mata">
              <Input type="number" min="1" max="8" value={form.qualifiersPerGroup} onChange={(e) => setForm({ ...form, qualifiersPerGroup: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Mínimo de inscritos">
                <Input type="number" min="2" value={form.minParticipants} onChange={(e) => setForm({ ...form, minParticipants: e.target.value })} />
              </Field>
              <Field label="Máximo de inscritos">
                <Input type="number" min="2" value={form.maxParticipants} placeholder="Sem limite" onChange={(e) => setForm({ ...form, maxParticipants: e.target.value })} />
              </Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Pontos por vitória (no grupo)">
                <Input type="number" min="0" value={form.standingPoints.win} onChange={(e) => setForm({ ...form, standingPoints: { ...form.standingPoints, win: e.target.value } })} />
              </Field>
              <Field label="Pontos por derrota">
                <Input type="number" min="0" value={form.standingPoints.loss} onChange={(e) => setForm({ ...form, standingPoints: { ...form.standingPoints, loss: e.target.value } })} />
              </Field>
            </div>

            <fieldset className="sm:col-span-2">
              <legend className="label">Critérios de classificação, em ordem</legend>
              <ol className="flex flex-col gap-1.5">
                {form.tiebreakers.map((tb, i) => (
                  <li key={tb} className="flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-1.5 text-sm">
                    <span className="w-5 font-display text-xs font-bold text-muted">{i + 1}</span>
                    <span className="flex-1">{TIEBREAKERS[tb]}</span>
                    <button type="button" className="rounded p-1 hover:bg-sand disabled:opacity-30" disabled={i === 0} onClick={() => moveTb(i, -1)} aria-label={`Subir ${TIEBREAKERS[tb]}`}>
                      <ArrowUp className="size-4" />
                    </button>
                    <button type="button" className="rounded p-1 hover:bg-sand disabled:opacity-30" disabled={i === form.tiebreakers.length - 1} onClick={() => moveTb(i, 1)} aria-label={`Descer ${TIEBREAKERS[tb]}`}>
                      <ArrowDown className="size-4" />
                    </button>
                    <button type="button" className="rounded p-1 hover:bg-sand disabled:opacity-30" disabled={form.tiebreakers.length === 1} onClick={() => setForm({ ...form, tiebreakers: form.tiebreakers.filter((x) => x !== tb) })} aria-label={`Remover ${TIEBREAKERS[tb]}`}>
                      <Trash2 className="size-4" />
                    </button>
                  </li>
                ))}
              </ol>
              <Select
                className="input mt-2"
                value=""
                onChange={(e) => e.target.value && setForm({ ...form, tiebreakers: [...form.tiebreakers, e.target.value] })}
                aria-label="Adicionar critério"
              >
                <option value="">Adicionar critério…</option>
                {Object.entries(TIEBREAKERS)
                  .filter(([k]) => !form.tiebreakers.includes(k))
                  .map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
              </Select>
            </fieldset>
            <Field label="Regras específicas" className="sm:col-span-2">
              <Textarea value={form.rules} onChange={(e) => setForm({ ...form, rules: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>
    </>
  );
}
