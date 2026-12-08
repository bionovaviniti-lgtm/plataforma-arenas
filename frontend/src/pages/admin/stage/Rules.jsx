import { useState } from 'react';
import { ArrowUp, ArrowDown } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { useLoad, useToast } from '../../../lib/context.jsx';
import { TIEBREAKERS, scoreUnit } from '../../../lib/format.js';
import { Field, Input, Select, AsyncButton } from '../../../components/ui.jsx';

export default function Rules({ board, onChange }) {
  const toast = useToast();
  const sc = board.stageCategory;
  const rules = useLoad(() => api.get('/admin/scoring-rules').then((r) => r.data), []);
  const locked = sc.status !== 'REGISTRATION';
  const [form, setForm] = useState({
    groupSize: sc.groupSize, minGroupSize: sc.minGroupSize, maxGroupSize: sc.maxGroupSize, qualifiersPerGroup: sc.qualifiersPerGroup,
    tiebreakers: sc.tiebreakers, standingPoints: sc.standingPoints, scoringRuleId: sc.scoringRuleId || '',
    scoreFormat: { ...(sc.scoreFormat || {}) },
  });
  const sf = form.scoreFormat;
  const move = (i, d) => {
    const list = [...form.tiebreakers];
    [list[i], list[i + d]] = [list[i + d], list[i]];
    setForm({ ...form, tiebreakers: list });
  };

  const save = async () => {
    const body = {
      qualifiersPerGroup: Number(form.qualifiersPerGroup),
      tiebreakers: form.tiebreakers,
      standingPoints: { win: Number(form.standingPoints.win), loss: Number(form.standingPoints.loss) },
      scoringRuleId: form.scoringRuleId ? Number(form.scoringRuleId) : null,
      scoreFormat: {
        unit: sf.unit, setsToWin: Number(sf.setsToWin), target: Number(sf.target), winBy: Number(sf.winBy),
        lastSetTarget: sf.lastSetTarget ? Number(sf.lastSetTarget) : null,
      },
    };
    if (!locked) Object.assign(body, { groupSize: Number(form.groupSize), minGroupSize: Number(form.minGroupSize), maxGroupSize: Number(form.maxGroupSize) });
    if (body.qualifiersPerGroup === sc.qualifiersPerGroup) delete body.qualifiersPerGroup;
    try {
      await api.put(`/admin/stages/categories/${sc.id}`, body);
      toast.success('Regras salvas. A classificação foi recalculada.');
      onChange();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <div className="card grid gap-5 p-5 lg:grid-cols-2">
      <p className="text-sm text-muted lg:col-span-2">
        Estas regras valem só para esta categoria nesta etapa (começam iguais às da categoria).
        {locked && ' Tamanho dos grupos fica travado depois que os grupos são gerados.'}
      </p>
      <div className="grid grid-cols-3 gap-3">
        <Field label="Alvo por grupo">
          <Input type="number" disabled={locked} value={form.groupSize} onChange={(e) => setForm({ ...form, groupSize: e.target.value })} />
        </Field>
        <Field label="Mínimo">
          <Input type="number" disabled={locked} value={form.minGroupSize} onChange={(e) => setForm({ ...form, minGroupSize: e.target.value })} />
        </Field>
        <Field label="Máximo">
          <Input type="number" disabled={locked} value={form.maxGroupSize} onChange={(e) => setForm({ ...form, maxGroupSize: e.target.value })} />
        </Field>
      </div>
      <Field label="Classificados por grupo">
        <Input type="number" min="1" value={form.qualifiersPerGroup} onChange={(e) => setForm({ ...form, qualifiersPerGroup: e.target.value })} />
      </Field>
      <fieldset className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:col-span-2">
        <legend className="label">Placar</legend>
        <Select value={sf.unit} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, unit: e.target.value } })} aria-label="Contagem">
          <option value="GAMES">Games</option>
          <option value="POINTS">Pontos</option>
        </Select>
        <Select value={sf.setsToWin} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, setsToWin: Number(e.target.value) } })} aria-label="Sets">
          <option value={1}>Set único</option>
          <option value={2}>Melhor de 3</option>
          <option value={3}>Melhor de 5</option>
        </Select>
        <Input type="number" value={sf.target} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, target: e.target.value } })} aria-label={`Set até (${scoreUnit(sf)})`} />
        <Input type="number" value={sf.winBy} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, winBy: e.target.value } })} aria-label="Vantagem mínima" />
        {sf.setsToWin > 1 && (
          <Field label="Set decisivo até" className="col-span-2">
            <Input type="number" value={sf.lastSetTarget || ''} onChange={(e) => setForm({ ...form, scoreFormat: { ...sf, lastSetTarget: e.target.value } })} />
          </Field>
        )}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Pontos por vitória">
          <Input type="number" value={form.standingPoints.win} onChange={(e) => setForm({ ...form, standingPoints: { ...form.standingPoints, win: e.target.value } })} />
        </Field>
        <Field label="Pontos por derrota">
          <Input type="number" value={form.standingPoints.loss} onChange={(e) => setForm({ ...form, standingPoints: { ...form.standingPoints, loss: e.target.value } })} />
        </Field>
      </div>
      <Field label="Tabela de pontuação do ranking" hint="Padrão: a mais específica cadastrada">
        <Select value={form.scoringRuleId} onChange={(e) => setForm({ ...form, scoringRuleId: e.target.value })}>
          <option value="">Automática</option>
          {(rules.data || []).map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </Select>
      </Field>
      <fieldset className="lg:col-span-2">
        <legend className="label">Critérios de desempate</legend>
        <ol className="flex flex-col gap-1.5">
          {form.tiebreakers.map((tb, i) => (
            <li key={tb} className="flex items-center gap-2 rounded-xl border border-line px-3 py-1.5 text-sm">
              <span className="w-5 font-display text-xs font-bold text-muted">{i + 1}</span>
              <span className="flex-1">{TIEBREAKERS[tb]}</span>
              <button type="button" className="rounded p-1 hover:bg-sand disabled:opacity-30" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir">
                <ArrowUp className="size-4" />
              </button>
              <button type="button" className="rounded p-1 hover:bg-sand disabled:opacity-30" disabled={i === form.tiebreakers.length - 1} onClick={() => move(i, 1)} aria-label="Descer">
                <ArrowDown className="size-4" />
              </button>
            </li>
          ))}
        </ol>
      </fieldset>
      <div className="flex justify-end lg:col-span-2">
        <AsyncButton onClick={save}>Salvar regras</AsyncButton>
      </div>
    </div>
  );
}
