import { useState } from 'react';
import { Plus, Pencil, Trash2 } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Checkbox, Badge, AsyncButton } from '../../components/ui.jsx';

const blank = {
  name: '', circuitId: '', categoryId: '', stageId: '', isDefault: false, participationPoints: 5, pointsPerWin: 0, rounding: 'NONE', minMatchesPlayed: 1,
  placements: [
    { from: 1, to: 1, points: 100 }, { from: 2, to: 2, points: 80 }, { from: 3, to: 3, points: 60 }, { from: 4, to: 4, points: 50 },
    { from: 5, to: 8, points: 30 }, { from: 9, to: 16, points: 15 },
  ],
};
const range = (p) => (p.from === p.to ? `${p.from}º` : `${p.from}º ao ${p.to}º`);

export default function Scoring() {
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(async () => {
    const [rules, circuits, categories] = await Promise.all([api.get('/admin/scoring-rules'), api.get('/admin/circuits'), api.get('/admin/categories')]);
    return { rules: rules.data, circuits: circuits.data, categories: categories.data };
  }, []);
  const [form, setForm] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const save = async () => {
    const body = {
      name: form.name, isDefault: form.isDefault, rounding: form.rounding,
      circuitId: form.circuitId ? Number(form.circuitId) : null, categoryId: form.categoryId ? Number(form.categoryId) : null, stageId: null,
      participationPoints: Number(form.participationPoints) || 0, pointsPerWin: Number(form.pointsPerWin) || 0,
      minMatchesPlayed: Number(form.minMatchesPlayed) || 0,
      placements: form.placements.map((p) => ({ from: Number(p.from), to: Number(p.to), points: Number(p.points) })),
    };
    try {
      if (form.id) await api.put(`/admin/scoring-rules/${form.id}`, body);
      else await api.post('/admin/scoring-rules', body);
      toast.success('Tabela salva. Etapas já homologadas mantêm os pontos que receberam.');
      setForm(null);
      reload();
    } catch (err) {
      toast.fromError(err);
    }
  };
  const setRow = (i, k, v) => setForm({ ...form, placements: form.placements.map((p, j) => (j === i ? { ...p, [k]: v } : p)) });

  return (
    <>
      <PageHeader
        title="Pontuação do ranking"
        subtitle="Quanto cada colocação vale. Vale a tabela mais específica: da etapa, do circuito e categoria, do circuito, da categoria, ou a padrão."
        actions={
          <button type="button" className="btn-primary" onClick={() => setForm({ ...blank, isDefault: data.rules.length === 0 })}>
            <Plus className="size-4" /> Nova tabela
          </button>
        }
      />
      {data.rules.length === 0 ? (
        <Empty title="Nenhuma tabela cadastrada">Sem tabela, o sistema usa 100, 80, 60, 50, 30 (5º–8º) e 15 (9º–16º).</Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.rules.map((r) => (
            <article key={r.id} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-base font-bold">{r.name}</h2>
                  <p className="text-xs text-muted">
                    {r.isDefault ? 'Tabela padrão' : [r.circuit?.name, r.category?.name, r.stage?.name].filter(Boolean).join(' · ') || 'Geral'}
                  </p>
                </div>
                {r.isDefault && <Badge tone="brand">Padrão</Badge>}
              </div>
              <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                {r.placements.map((p) => (
                  <li key={p.from} className="flex justify-between">
                    <span className="text-muted">{range(p)}</span>
                    <span className="font-semibold tabular-nums">{p.points}</span>
                  </li>
                ))}
              </ul>
              <p className="mt-3 text-xs text-muted">
                Participação: {r.participationPoints} · por vitória: {r.pointsPerWin} · mínimo de {r.minMatchesPlayed} jogo(s)
              </p>
              <button type="button" className="btn-ghost btn-sm mt-3" onClick={() => setForm({ ...r, circuitId: r.circuitId || '', categoryId: r.categoryId || '', stageId: r.stageId || '' })}>
                <Pencil className="size-3.5" /> Editar
              </button>
            </article>
          ))}
        </div>
      )}
      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? 'Editar tabela' : 'Nova tabela de pontuação'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={save} disabled={!form?.name}>
              Salvar tabela
            </AsyncButton>
          </>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" className="sm:col-span-2">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="Vale para o circuito">
              <Select value={form.circuitId} onChange={(e) => setForm({ ...form, circuitId: e.target.value })}>
                <option value="">Qualquer circuito</option>
                {data.circuits.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Vale para a categoria">
              <Select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })}>
                <option value="">Qualquer categoria</option>
                {data.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="label">Pontos por colocação</legend>
              <div className="flex flex-col gap-2">
                {form.placements.map((p, i) => (
                  <div key={i} className="flex items-center gap-2 text-sm">
                    <Input type="number" min="1" value={p.from} onChange={(e) => setRow(i, 'from', e.target.value)} aria-label="De" className="input w-20" />
                    <span className="text-muted">a</span>
                    <Input type="number" min="1" value={p.to} onChange={(e) => setRow(i, 'to', e.target.value)} aria-label="Até" />
                    <span className="text-muted">lugar:</span>
                    <Input type="number" min="0" value={p.points} onChange={(e) => setRow(i, 'points', e.target.value)} aria-label="Pontos" />
                    <button type="button" className="rounded-lg p-2 hover:bg-sand" onClick={() => setForm({ ...form, placements: form.placements.filter((_, j) => j !== i) })} aria-label="Remover faixa">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="btn-ghost btn-sm mt-2"
                onClick={() => {
                  const last = form.placements.at(-1);
                  const next = last ? Number(last.to) + 1 : 1;
                  setForm({ ...form, placements: [...form.placements, { from: next, to: next, points: 0 }] });
                }}
              >
                <Plus className="size-3.5" /> Faixa
              </button>
            </fieldset>
            <Field label="Pontos de participação">
              <Input type="number" min="0" value={form.participationPoints} onChange={(e) => setForm({ ...form, participationPoints: e.target.value })} />
            </Field>
            <Field label="Pontos por vitória">
              <Input type="number" min="0" step="0.5" value={form.pointsPerWin} onChange={(e) => setForm({ ...form, pointsPerWin: e.target.value })} />
            </Field>
            <Field label="Mínimo de jogos para pontuar">
              <Input type="number" min="0" value={form.minMatchesPlayed} onChange={(e) => setForm({ ...form, minMatchesPlayed: e.target.value })} />
            </Field>
            <Field label="Arredondamento">
              <Select value={form.rounding} onChange={(e) => setForm({ ...form, rounding: e.target.value })}>
                <option value="NONE">Sem arredondar</option>
                <option value="ROUND">Mais próximo</option>
                <option value="FLOOR">Para baixo</option>
                <option value="CEIL">Para cima</option>
              </Select>
            </Field>
            <Checkbox label="Tabela padrão da arena" checked={form.isDefault} onChange={(v) => setForm({ ...form, isDefault: v })} />
            {form.id && (
              <AsyncButton
                className="btn-ghost text-red-700 sm:col-span-2 sm:justify-self-start"
                confirm="Excluir esta tabela?"
                onClick={async () => {
                  try {
                    await api.delete(`/admin/scoring-rules/${form.id}`);
                    setForm(null);
                    reload();
                  } catch (err) {
                    toast.fromError(err);
                  }
                }}
              >
                <Trash2 className="size-4" /> Excluir tabela
              </AsyncButton>
            )}
          </div>
        )}
      </Modal>
    </>
  );
}
