import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, MapPin, CalendarDays, ChevronRight } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { STAGE_STATUS, STAGE_FORMATS, dateBR } from '../../lib/format.js';
import { PageHeader, Spinner, ErrorBox, Empty, Modal, Field, Input, Select, Textarea, Badge, Checkbox, AsyncButton } from '../../components/ui.jsx';

export const STAGE_TONE = { PLANNING: 'gray', REGISTRATION_OPEN: 'blue', REGISTRATION_CLOSED: 'yellow', IN_PROGRESS: 'green', FINISHED: 'brand' };

export function StageForm({ form, setForm, circuits }) {
  const circuit = circuits.find((c) => c.id === Number(form.circuitId));
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {!form.id && (
        <Field label="Circuito" className="sm:col-span-2">
          <Select value={form.circuitId} onChange={(e) => setForm({ ...form, circuitId: e.target.value, categoryIds: [] })}>
            <option value="">Escolha o circuito</option>
            {circuits.filter((c) => c.status !== 'ARCHIVED').map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      <Field label="Nome da etapa">
        <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Etapa 1" />
      </Field>
      <Field label="Data">
        <Input type="date" value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      </Field>
      <Field label="Local" className="sm:col-span-2">
        <Input value={form.location} onChange={(e) => setForm({ ...form, location: e.target.value })} />
      </Field>
      <Field label="Formato">
        <Select value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })}>
          {Object.entries(STAGE_FORMATS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Status">
        <Select value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
          {Object.entries(STAGE_STATUS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </Select>
      </Field>
      <Field label="Inscrições de">
        <Input type="date" value={form.registrationStart} onChange={(e) => setForm({ ...form, registrationStart: e.target.value })} />
      </Field>
      <Field label="Inscrições até">
        <Input type="date" value={form.registrationEnd} onChange={(e) => setForm({ ...form, registrationEnd: e.target.value })} />
      </Field>
      {!form.id && circuit && (
        <fieldset className="sm:col-span-2">
          <legend className="label">Categorias desta etapa</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {circuit.categories.map((c) => (
              <Checkbox
                key={c.id}
                label={c.name}
                checked={form.categoryIds.includes(c.id)}
                onChange={(v) => setForm({ ...form, categoryIds: v ? [...form.categoryIds, c.id] : form.categoryIds.filter((x) => x !== c.id) })}
              />
            ))}
          </div>
        </fieldset>
      )}
      <Field label="Observações" className="sm:col-span-2">
        <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
      </Field>
    </div>
  );
}

export const stageBody = (form) => ({
  name: form.name, date: form.date || null, location: form.location, format: form.format, status: form.status,
  registrationStart: form.registrationStart || null, registrationEnd: form.registrationEnd || null, notes: form.notes,
});

export default function Stages() {
  const toast = useToast();
  const { can } = useAuth();
  const [circuitId, setCircuitId] = useState('');
  const circuits = useLoad(() => api.get('/admin/circuits').then((r) => r.data), []);
  const stages = useLoad(() => api.get(`/admin/stages${circuitId ? `?circuitId=${circuitId}` : ''}`).then((r) => r.data), [circuitId]);
  const [form, setForm] = useState(null);

  const create = async () => {
    try {
      const { data } = await api.post('/admin/stages', { ...stageBody(form), circuitId: Number(form.circuitId), categoryIds: form.categoryIds });
      toast.success('Etapa criada');
      setForm(null);
      stages.reload();
      return data;
    } catch (err) {
      toast.fromError(err);
      return null;
    }
  };

  return (
    <>
      <PageHeader
        title="Etapas"
        subtitle="Abra uma etapa para lançar as duplas, gerar grupos e jogos, lançar placares e homologar."
        actions={
          can('ADMIN', 'ORGANIZER') && (
            <button
              type="button"
              className="btn-primary"
              onClick={() => setForm({ circuitId: circuitId || circuits.data?.find((c) => c.status === 'ACTIVE')?.id || '', name: '', date: '', location: '', format: 'GROUPS_KNOCKOUT', status: 'PLANNING', registrationStart: '', registrationEnd: '', notes: '', categoryIds: [] })}
            >
              <Plus className="size-4" /> Nova etapa
            </button>
          )
        }
      />
      <div className="mb-4">
        <Select value={circuitId} onChange={(e) => setCircuitId(e.target.value)} aria-label="Filtrar por circuito">
          <option value="">Todos os circuitos</option>
          {(circuits.data || []).map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
      </div>
      {stages.loading ? (
        <Spinner />
      ) : stages.error ? (
        <ErrorBox message={stages.error} onRetry={stages.reload} />
      ) : stages.data.length === 0 ? (
        <Empty title="Nenhuma etapa">Crie a primeira etapa de um circuito.</Empty>
      ) : (
        <ul className="grid gap-3">
          {stages.data.map((s) => (
            <li key={s.id}>
              <Link to={`/painel/etapas/${s.id}`} className="card flex items-center gap-4 p-4 transition hover:border-brand">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-display text-base font-bold">{s.name}</h2>
                    <Badge tone={STAGE_TONE[s.status]}>{STAGE_STATUS[s.status]}</Badge>
                  </div>
                  <p className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
                    <span>{s.circuit.name}</span>
                    {s.date && (
                      <span className="inline-flex items-center gap-1">
                        <CalendarDays className="size-3.5" aria-hidden="true" /> {dateBR(s.date)}
                      </span>
                    )}
                    {s.location && (
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="size-3.5" aria-hidden="true" /> {s.location}
                      </span>
                    )}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {s.categories.map((sc) => (
                      <Badge key={sc.id}>
                        {sc.category.name} · {sc._count.registrations}
                      </Badge>
                    ))}
                  </div>
                </div>
                <ChevronRight className="size-4 text-muted" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}
      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title="Nova etapa"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setForm(null)}>
              Cancelar
            </button>
            <AsyncButton onClick={create} disabled={!form?.name || !form?.circuitId}>
              Criar etapa
            </AsyncButton>
          </>
        }
      >
        {form && <StageForm form={form} setForm={setForm} circuits={circuits.data || []} />}
      </Modal>
    </>
  );
}
