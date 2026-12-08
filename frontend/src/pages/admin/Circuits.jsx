import { useState } from 'react';
import { Plus, Pencil, Archive } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useLoad, useToast } from '../../lib/context.jsx';
import { CIRCUIT_STATUS, PERIODS, dateBR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, Badge, Checkbox, AsyncButton } from '../../components/ui.jsx';

const STATUS_TONE = { PLANNING: 'gray', ACTIVE: 'green', FINISHED: 'blue', ARCHIVED: 'gray' };
const blank = { name: '', description: '', seasonId: '', period: 'ANNUAL', startDate: '', endDate: '', status: 'PLANNING', rules: '', categoryIds: [], countBestStages: '', minStagesForRanking: 0 };

export default function Circuits() {
  const toast = useToast();
  const { data, loading, error, reload } = useLoad(async () => {
    const [circuits, categories, seasons] = await Promise.all([api.get('/admin/circuits'), api.get('/admin/categories'), api.get('/admin/seasons')]);
    return { circuits: circuits.data, categories: categories.data, seasons: seasons.data };
  }, []);
  const [form, setForm] = useState(null);
  const [seasonModal, setSeasonModal] = useState(false);

  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;

  const edit = (c) =>
    setForm({
      id: c.id, name: c.name, description: c.description || '', seasonId: c.seasonId || '', period: c.period,
      startDate: c.startDate?.slice(0, 10) || '', endDate: c.endDate?.slice(0, 10) || '', status: c.status, rules: c.rules || '',
      categoryIds: c.categories.map((x) => x.id), countBestStages: c.rankingConfig?.countBestStages || '',
      minStagesForRanking: c.rankingConfig?.minStagesForRanking || 0,
    });

  const save = async () => {
    const body = {
      name: form.name, description: form.description, seasonId: form.seasonId ? Number(form.seasonId) : null, period: form.period,
      startDate: form.startDate || null, endDate: form.endDate || null, status: form.status, rules: form.rules, categoryIds: form.categoryIds,
      rankingConfig: { countBestStages: form.countBestStages ? Number(form.countBestStages) : null, minStagesForRanking: Number(form.minStagesForRanking) || 0 },
    };
    try {
      if (form.id) await api.put(`/admin/circuits/${form.id}`, body);
      else await api.post('/admin/circuits', body);
      toast.success('Circuito salvo');
      setForm(null);
      reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PageHeader
        title="Circuitos"
        subtitle="Cada circuito tem seu próprio ranking. Arquivar preserva todo o histórico."
        actions={
          <>
            <button type="button" className="btn-ghost" onClick={() => setSeasonModal(true)}>
              Temporadas
            </button>
            <button type="button" className="btn-primary" onClick={() => setForm({ ...blank })}>
              <Plus className="size-4" /> Novo circuito
            </button>
          </>
        }
      />
      {data.circuits.length === 0 ? (
        <Empty title="Nenhum circuito ainda" action={<button className="btn-primary" type="button" onClick={() => setForm({ ...blank })}>Criar o primeiro circuito</button>}>
          Crie um circuito (ex.: Circuito 2027), escolha as categorias e depois cadastre as etapas.
        </Empty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {data.circuits.map((c) => (
            <article key={c.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-lg font-bold">{c.name}</h2>
                  <p className="text-sm text-muted">
                    {PERIODS[c.period]}
                    {c.season ? ` · Temporada ${c.season.name}` : ''}
                    {c.startDate ? ` · ${dateBR(c.startDate)} a ${dateBR(c.endDate)}` : ''}
                  </p>
                </div>
                <Badge tone={STATUS_TONE[c.status]}>{CIRCUIT_STATUS[c.status]}</Badge>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {c.categories.map((cat) => (
                  <Badge key={cat.id}>{cat.name}</Badge>
                ))}
              </div>
              <div className="mt-4 flex items-center justify-between text-sm">
                <span className="text-muted">{c._count.stages} etapa(s)</span>
                <div className="flex gap-2">
                  {c.status !== 'ARCHIVED' && (
                    <AsyncButton
                      className="btn-ghost btn-sm"
                      confirm="Arquivar este circuito? O histórico continua disponível."
                      onClick={async () => {
                        await api.post(`/admin/circuits/${c.id}/archive`).catch(toast.fromError);
                        reload();
                      }}
                    >
                      <Archive className="size-3.5" /> Arquivar
                    </AsyncButton>
                  )}
                  <button type="button" className="btn-ghost btn-sm" onClick={() => edit(c)}>
                    <Pencil className="size-3.5" /> Editar
                  </button>
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title={form?.id ? 'Editar circuito' : 'Novo circuito'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={save} disabled={!form?.name}>
              Salvar circuito
            </AsyncButton>
          </>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Nome" className="sm:col-span-2">
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Circuito 2027" />
            </Field>
            <Field label="Temporada">
              <Select value={form.seasonId} onChange={(e) => setForm({ ...form, seasonId: e.target.value })}>
                <option value="">Sem temporada</option>
                {data.seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Período">
              <Select value={form.period} onChange={(e) => setForm({ ...form, period: e.target.value })}>
                {Object.entries(PERIODS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Início">
              <Input type="date" value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
            </Field>
            <Field label="Encerramento">
              <Input type="date" value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </Field>
            <Field label="Status">
              <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                {Object.entries(CIRCUIT_STATUS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Contar só as melhores etapas" hint="Vazio = soma todas as etapas">
              <Input type="number" min="1" value={form.countBestStages} onChange={(e) => setForm({ ...form, countBestStages: e.target.value })} />
            </Field>
            <Field label="Mínimo de etapas para aparecer no ranking">
              <Input type="number" min="0" value={form.minStagesForRanking} onChange={(e) => setForm({ ...form, minStagesForRanking: e.target.value })} />
            </Field>
            <fieldset className="sm:col-span-2">
              <legend className="label">Categorias do circuito</legend>
              {data.categories.length === 0 ? (
                <p className="text-sm text-muted">Cadastre categorias primeiro.</p>
              ) : (
                <div className="flex flex-wrap gap-x-5 gap-y-2">
                  {data.categories.map((cat) => (
                    <Checkbox
                      key={cat.id}
                      label={cat.name}
                      checked={form.categoryIds.includes(cat.id)}
                      onChange={(v) => setForm({ ...form, categoryIds: v ? [...form.categoryIds, cat.id] : form.categoryIds.filter((x) => x !== cat.id) })}
                    />
                  ))}
                </div>
              )}
            </fieldset>
            <Field label="Descrição" className="sm:col-span-2">
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
            </Field>
            <Field label="Regulamento" className="sm:col-span-2">
              <Textarea value={form.rules} onChange={(e) => setForm({ ...form, rules: e.target.value })} />
            </Field>
          </div>
        )}
      </Modal>

      <SeasonsModal open={seasonModal} onClose={() => setSeasonModal(false)} seasons={data.seasons} onSaved={reload} />
    </>
  );
}

function SeasonsModal({ open, onClose, seasons, onSaved }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', year: new Date().getFullYear() });
  return (
    <Modal open={open} onClose={onClose} title="Temporadas" size="sm">
      <ul className="mb-4 divide-y divide-line">
        {seasons.map((s) => (
          <li key={s.id} className="flex justify-between py-2 text-sm">
            <span className="font-semibold">{s.name}</span>
            <span className="text-muted">{s._count.circuits} circuito(s)</span>
          </li>
        ))}
        {seasons.length === 0 && <li className="py-2 text-sm text-muted">Nenhuma temporada.</li>}
      </ul>
      <div className="flex items-end gap-2">
        <Field label="Nome" className="flex-1">
          <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="2027" />
        </Field>
        <Field label="Ano" className="w-24">
          <Input type="number" value={form.year} onChange={(e) => setForm({ ...form, year: e.target.value })} />
        </Field>
        <AsyncButton
          disabled={!form.name}
          onClick={async () => {
            try {
              await api.post('/admin/seasons', { name: form.name, year: Number(form.year) });
              setForm({ name: '', year: form.year });
              onSaved();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Adicionar
        </AsyncButton>
      </div>
    </Modal>
  );
}
