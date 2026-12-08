import { useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast } from '../../lib/context.jsx';
import { PageHeader, Field, Select, AsyncButton, Spinner, Empty, Tabs } from '../../components/ui.jsx';
import { RankingPost, ChampionsPost, ResultsPost, Preview, exportPng } from '../../components/ShareCards.jsx';

export default function Posts() {
  const { arena } = useAuth();
  const toast = useToast();
  const [kind, setKind] = useState('ranking');
  const [format, setFormat] = useState('post');
  const ref = useRef(null);
  const circuits = useLoad(() => api.get('/admin/circuits').then((r) => r.data), []);
  const stages = useLoad(() => api.get('/admin/stages').then((r) => r.data), []);
  const [sel, setSel] = useState({ circuitId: '', categoryId: '', scId: '' });

  useEffect(() => {
    const c = circuits.data?.find((x) => x.status === 'ACTIVE') || circuits.data?.[0];
    if (c && !sel.circuitId) setSel((s) => ({ ...s, circuitId: String(c.id), categoryId: String(c.categories[0]?.id || '') }));
  }, [circuits.data, sel.circuitId]);
  const stageCats = useMemo(
    () => (stages.data || []).flatMap((s) => s.categories.map((c) => ({ id: c.id, label: `${s.name} · ${c.category.name}`, stage: s.name, category: c.category.name, status: c.status }))),
    [stages.data]
  );
  useEffect(() => {
    if (!sel.scId && stageCats.length) setSel((s) => ({ ...s, scId: String((stageCats.find((x) => x.status === 'HOMOLOGATED') || stageCats[0]).id) }));
  }, [stageCats, sel.scId]);

  const circuit = circuits.data?.find((c) => c.id === Number(sel.circuitId));
  const ranking = useLoad(
    () => (kind === 'ranking' && sel.circuitId && sel.categoryId ? api.get(`/admin/rankings?circuitId=${sel.circuitId}&categoryId=${sel.categoryId}`).then((r) => r.data) : Promise.resolve(null)),
    [kind, sel.circuitId, sel.categoryId]
  );
  const board = useLoad(
    () => (kind !== 'ranking' && sel.scId ? api.get(`/admin/stage-categories/${sel.scId}/board`).then((r) => r.data) : Promise.resolve(null)),
    [kind, sel.scId]
  );
  const finals = useLoad(
    () => (kind === 'champions' && sel.scId ? api.get(`/admin/stage-categories/${sel.scId}/final-standings`).then((r) => r.data) : Promise.resolve(null)),
    [kind, sel.scId]
  );
  const sc = stageCats.find((x) => x.id === Number(sel.scId));

  let art = null;
  if (kind === 'ranking' && ranking.data?.length) {
    art = <RankingPost ref={ref} arena={arena} format={format} circuit={circuit?.name} category={circuit?.categories.find((c) => c.id === Number(sel.categoryId))?.name} rows={ranking.data.filter((r) => r.position)} />;
  } else if (kind === 'champions' && finals.data?.ready) {
    const podium = finals.data.placements.slice(0, 3).map((p) => ({ placement: p.placement, label: p.registration.label, athletes: p.registration.athletes }));
    art = <ChampionsPost ref={ref} arena={arena} format={format} stage={sc?.stage} category={sc?.category} podium={podium} />;
  } else if (kind === 'results' && board.data) {
    const done = board.data.matches.filter((m) => m.result && !m.isBye).slice(-9).reverse();
    if (done.length) art = <ResultsPost ref={ref} arena={arena} format={format} eyebrow={`${sc?.stage} · ${sc?.category}`} title="Resultados" matches={done} />;
  }
  const loading = ranking.loading || board.loading || finals.loading;

  return (
    <>
      <PageHeader title="Posts para Instagram" subtitle="Artes prontas com a logo e as cores da arena. Escolha o modelo, confira e baixe a imagem." />
      <Tabs
        value={kind}
        onChange={setKind}
        tabs={[
          { value: 'ranking', label: 'Ranking' },
          { value: 'champions', label: 'Campeões da etapa' },
          { value: 'results', label: 'Resultados' },
        ]}
      />
      <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
        <div className="card flex flex-col gap-4 p-4">
          {kind === 'ranking' ? (
            <>
              <Field label="Circuito">
                <Select value={sel.circuitId} onChange={(e) => setSel({ ...sel, circuitId: e.target.value, categoryId: String(circuits.data.find((c) => c.id === Number(e.target.value))?.categories[0]?.id || '') })}>
                  {(circuits.data || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label="Categoria">
                <Select value={sel.categoryId} onChange={(e) => setSel({ ...sel, categoryId: e.target.value })}>
                  {(circuit?.categories || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              </Field>
            </>
          ) : (
            <Field label="Etapa e categoria">
              <Select value={sel.scId} onChange={(e) => setSel({ ...sel, scId: e.target.value })}>
                {stageCats.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Formato">
            <Select value={format} onChange={(e) => setFormat(e.target.value)}>
              <option value="post">Post (1080 × 1080)</option>
              <option value="story">Story (1080 × 1920)</option>
            </Select>
          </Field>
          <AsyncButton
            className="btn-brand"
            disabled={!art}
            onClick={async () => {
              try {
                await exportPng(ref.current, `${kind}-${format}.png`);
              } catch {
                toast.error('Não foi possível gerar a imagem. Tente de novo.');
              }
            }}
          >
            <Download className="size-4" /> Baixar imagem
          </AsyncButton>
        </div>
        <div className="flex justify-center">
          {loading ? (
            <Spinner />
          ) : art ? (
            <Preview format={format} scale={format === 'story' ? 0.3 : 0.45}>
              {art}
            </Preview>
          ) : (
            <Empty title="Nada para mostrar ainda">
              {kind === 'ranking' ? 'O ranking desta categoria ainda está vazio.' : kind === 'champions' ? 'A classificação final aparece quando todos os jogos terminarem.' : 'Nenhum resultado lançado nesta categoria.'}
            </Empty>
          )}
        </div>
      </div>
    </>
  );
}
