import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Pencil, Plus, CalendarDays, MapPin } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { STAGE_STATUS, STAGE_FORMATS, SC_STATUS, SPORTS, dateBR, scoreUnit } from '../../lib/format.js';
import { Spinner, ErrorBox, Empty, Tabs, Badge, Modal, AsyncButton, Select, Field } from '../../components/ui.jsx';
import { StageForm, stageBody, STAGE_TONE } from './Stages.jsx';
import { formatText } from './Categories.jsx';
import Registrations from './stage/Registrations.jsx';
import Groups from './stage/Groups.jsx';
import Knockout from './stage/Knockout.jsx';
import Final from './stage/Final.jsx';
import Rules from './stage/Rules.jsx';
import ResultModal from './stage/ResultModal.jsx';

export default function StageDetail() {
  const { id } = useParams();
  const toast = useToast();
  const { can } = useAuth();
  const canManage = can('ADMIN', 'ORGANIZER');
  const canScore = can('ADMIN', 'ORGANIZER', 'RESULTS_OPERATOR');
  const [params, setParams] = useSearchParams();
  const stage = useLoad(() => api.get(`/admin/stages/${id}`).then((r) => r.data), [id]);
  const scId = Number(params.get('categoria')) || stage.data?.categories[0]?.id;
  const tab = params.get('aba') || 'inscritos';
  const board = useLoad(() => (scId ? api.get(`/admin/stage-categories/${scId}/board`).then((r) => r.data) : Promise.resolve(null)), [scId]);
  const [editing, setEditing] = useState(null);
  const [addCat, setAddCat] = useState(null);
  const [resultMatch, setResultMatch] = useState(null);
  const circuits = useLoad(() => (canManage ? api.get('/admin/circuits').then((r) => r.data) : Promise.resolve([])), []);

  useEffect(() => {
    // resultados lançados de outro computador aparecem sem recarregar
    const t = setInterval(() => document.visibilityState === 'visible' && !resultMatch && board.reload(), 30000);
    return () => clearInterval(t);
  }, [board, resultMatch]);

  if (stage.loading) return <Spinner />;
  if (stage.error) return <ErrorBox message={stage.error} onRetry={stage.reload} />;
  const s = stage.data;
  const setTab = (aba) => setParams({ categoria: String(scId), aba });
  const refresh = () => {
    board.reload();
    stage.reload();
  };
  const sc = board.data?.stageCategory;
  const unit = scoreUnit(sc?.scoreFormat);
  const circuit = (circuits.data || []).find((c) => c.id === s.circuitId);
  const missingCats = circuit ? circuit.categories.filter((c) => !s.categories.some((x) => x.category.id === c.id)) : [];

  return (
    <>
      <Link to="/painel/etapas" className="mb-4 inline-flex items-center gap-1 text-sm font-semibold text-muted hover:text-ink">
        <ArrowLeft className="size-4" aria-hidden="true" /> Etapas
      </Link>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="h-display text-2xl sm:text-3xl">{s.name}</h1>
            <Badge tone={STAGE_TONE[s.status]}>{STAGE_STATUS[s.status]}</Badge>
          </div>
          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">
            <span>{s.circuit.name}</span>
            <span>{STAGE_FORMATS[s.format]}</span>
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
        </div>
        {canManage && (
          <div className="flex gap-2">
            {missingCats.length > 0 && (
              <button type="button" className="btn-ghost" onClick={() => setAddCat(String(missingCats[0].id))}>
                <Plus className="size-4" /> Categoria
              </button>
            )}
            <button
              type="button"
              className="btn-ghost"
              onClick={() =>
                setEditing({
                  id: s.id, name: s.name, date: s.date?.slice(0, 10) || '', location: s.location || '', format: s.format, status: s.status,
                  registrationStart: s.registrationStart?.slice(0, 10) || '', registrationEnd: s.registrationEnd?.slice(0, 10) || '', notes: s.notes || '',
                })
              }
            >
              <Pencil className="size-4" /> Editar etapa
            </button>
          </div>
        )}
      </div>

      {s.categories.length === 0 ? (
        <Empty title="Esta etapa ainda não tem categorias">Adicione as categorias que serão disputadas.</Empty>
      ) : (
        <>
          <div className="mb-4 flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Categorias da etapa">
            {s.categories.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={c.id === scId}
                onClick={() => setParams({ categoria: String(c.id), aba: tab })}
                className={`shrink-0 rounded-2xl border px-4 py-2.5 text-left transition ${c.id === scId ? 'border-ink bg-ink text-white' : 'border-line bg-white hover:border-brand'}`}
              >
                <span className="block text-sm font-bold">{c.category.name}</span>
                <span className={`block text-xs ${c.id === scId ? 'text-white/70' : 'text-muted'}`}>
                  {SC_STATUS[c.status]} · {c._count.registrations} inscritos
                </span>
              </button>
            ))}
          </div>
          {board.loading && !board.data ? (
            <Spinner />
          ) : board.error ? (
            <ErrorBox message={board.error} onRetry={board.reload} />
          ) : (
            board.data && (
              <>
                <p className="mb-3 text-xs text-muted">
                  {SPORTS[sc.category.sport] || ''} · {formatText(sc.scoreFormat)} ·{' '}
                  {sc.participantType === 'ROTATING' ? 'duplas rotativas' : 'duplas fixas'}
                </p>
                <Tabs
                  value={tab}
                  onChange={setTab}
                  tabs={[
                    { value: 'inscritos', label: 'Inscritos', count: board.data.registrations.length },
                    { value: 'grupos', label: 'Grupos e jogos' },
                    { value: 'matamata', label: 'Mata-mata' },
                    { value: 'final', label: 'Classificação final' },
                    ...(canManage ? [{ value: 'regras', label: 'Regras' }] : []),
                  ]}
                />
                {tab === 'inscritos' && <Registrations board={board.data} canEdit={canManage} onChange={refresh} />}
                {tab === 'grupos' && <Groups board={board.data} canManage={canManage} canScore={canScore} onChange={refresh} onResult={setResultMatch} unit={unit} />}
                {tab === 'matamata' && <Knockout board={board.data} canManage={canManage} canScore={canScore} onChange={refresh} onResult={setResultMatch} />}
                {tab === 'final' && <Final board={board.data} canManage={canManage} onChange={refresh} />}
                {tab === 'regras' && canManage && <Rules key={sc.id + sc.status} board={board.data} onChange={refresh} />}
              </>
            )
          )}
        </>
      )}

      {resultMatch && (
        <ResultModal
          match={resultMatch}
          format={sc?.scoreFormat}
          onClose={() => setResultMatch(null)}
          onSaved={() => {
            setResultMatch(null);
            refresh();
          }}
        />
      )}

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title="Editar etapa"
        size="lg"
        footer={
          <>
            <button type="button" className="btn-ghost" onClick={() => setEditing(null)}>
              Cancelar
            </button>
            <AsyncButton
              onClick={async () => {
                try {
                  await api.put(`/admin/stages/${s.id}`, stageBody(editing));
                  toast.success('Etapa atualizada');
                  setEditing(null);
                  stage.reload();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Salvar
            </AsyncButton>
          </>
        }
      >
        {editing && <StageForm form={editing} setForm={setEditing} circuits={circuits.data || []} />}
      </Modal>

      <Modal
        open={addCat !== null}
        onClose={() => setAddCat(null)}
        title="Adicionar categoria à etapa"
        size="sm"
        footer={
          <AsyncButton
            onClick={async () => {
              try {
                const { data } = await api.post(`/admin/stages/${s.id}/categories`, { categoryId: Number(addCat) });
                setAddCat(null);
                await stage.reload();
                setParams({ categoria: String(data.id), aba: 'inscritos' });
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Adicionar
          </AsyncButton>
        }
      >
        <Field label="Categoria">
          <Select value={addCat || ''} onChange={(e) => setAddCat(e.target.value)}>
            {missingCats.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
      </Modal>
    </>
  );
}
