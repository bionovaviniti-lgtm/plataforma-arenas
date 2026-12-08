import { useState } from 'react';
import { MessageCircle, Plus, Users } from 'lucide-react';
import { publicApi, arenaSlug } from '../../lib/api.js';
import { useArena, useLoad, useToast } from '../../lib/context.jsx';
import { dayLabel, todayISO, addDaysISO, SPORTS, LEVELS, LOOKING_FOR, whatsappUrl } from '../../lib/format.js';
import { Spinner, ErrorBox, Modal, Field, Input, Select, Textarea, Checkbox, AsyncButton, Badge } from '../../components/ui.jsx';
import { PortalHero } from './PortalLayout.jsx';

const STORE = `partners:${arenaSlug}`;
const mine = {
  list() {
    try {
      return JSON.parse(localStorage.getItem(STORE) || '[]');
    } catch {
      return [];
    }
  },
  save(list) {
    try {
      localStorage.setItem(STORE, JSON.stringify(list.slice(0, 10)));
    } catch {
      /* sem armazenamento */
    }
  },
};

export default function Partners() {
  const { arena } = useArena();
  const toast = useToast();
  const [sport, setSport] = useState('');
  const [level, setLevel] = useState('');
  const [form, setForm] = useState(null);
  const [own, setOwn] = useState(() => mine.list().filter((p) => p.date >= todayISO()));
  const meta = useLoad(() => publicApi.get('/public/partners/meta').then((r) => r.data), []);
  const list = useLoad(() => publicApi.get('/public/partners', { params: { sport: sport || undefined, level: level || undefined } }).then((r) => r.data), [sport, level]);
  const ownCodes = new Map(own.map((p) => [p.id, p.code]));

  const days = [];
  for (const p of list.data || []) {
    let d = days.find((x) => x.date === p.date);
    if (!d) days.push((d = { date: p.date, posts: [] }));
    d.posts.push(p);
  }

  const closeOwn = async (p) => {
    try {
      await publicApi.post(`/public/partners/mine/${ownCodes.get(p.id)}/close`);
      const next = own.filter((x) => x.id !== p.id);
      setOwn(next);
      mine.save(next);
      toast.success('Anúncio tirado do mural. Bom jogo!');
      list.reload();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <>
      <PortalHero title="Encontre parceiro" subtitle="Procurando dupla, adversários ou alguém para fechar o jogo? Publique aqui e combine direto pelo WhatsApp.">
        <button
          type="button"
          className="btn-brand mt-6 min-h-12 px-6 text-base"
          onClick={() =>
            setForm({ name: '', phone: '', sport: arena.sports[0], lookingFor: 'DUPLA', level: 'INTERMEDIARIO', category: '', date: addDaysISO(todayISO(), 1), time: '19:00', message: '', consent: false })
          }
        >
          <Plus className="size-5" /> Publicar anúncio
        </button>
      </PortalHero>

      <div className="mx-auto max-w-6xl px-4 py-6">
        <div className="mb-6 flex flex-wrap gap-2" aria-label="Filtros">
          {[['', 'Todos'], ...(arena.sports.length > 1 ? arena.sports.map((s) => [s, SPORTS[s]]) : [])].map(([k, l]) => (
            <Chip key={`s${k}`} on={sport === k} onClick={() => setSport(k)}>
              {l}
            </Chip>
          ))}
          <span className="mx-1 w-px self-stretch bg-line" aria-hidden="true" />
          {Object.entries(LEVELS).map(([k, l]) => (
            <Chip key={k} on={level === k} onClick={() => setLevel(level === k ? '' : k)}>
              {l}
            </Chip>
          ))}
        </div>

        {list.loading ? (
          <Spinner />
        ) : list.error ? (
          <ErrorBox message={list.error} onRetry={list.reload} />
        ) : days.length === 0 ? (
          <div className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
            <Users className="size-7 text-brand" aria-hidden="true" />
            <p className="font-display text-lg font-bold">Ninguém procurando parceiro {sport || level ? 'com esse filtro' : 'agora'}</p>
            <p className="max-w-md text-sm text-muted">Seja o primeiro: publique o dia e o horário que você quer jogar e a galera da arena te chama.</p>
          </div>
        ) : (
          <div className="flex flex-col gap-8">
            {days.map((d) => (
              <section key={d.date} aria-labelledby={`d-${d.date}`}>
                <h2 id={`d-${d.date}`} className="h-display mb-3 text-xl">
                  {d.date === todayISO() ? 'Hoje' : d.date === addDaysISO(todayISO(), 1) ? 'Amanhã' : dayLabel(d.date)}
                </h2>
                <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  {d.posts.map((p) => (
                    <li key={p.id} className="card flex flex-col p-4">
                      <div className="flex items-start gap-3">
                        <span className="rounded-xl bg-ink px-2.5 py-1.5 font-display text-lg font-extrabold text-brand-2 tabular-nums">{p.time}</span>
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold">{p.name}</p>
                          <p className="text-sm text-brand">{LOOKING_FOR[p.lookingFor]}</p>
                        </div>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-1.5">
                        <Badge>{SPORTS[p.sport]}</Badge>
                        <Badge tone="brand">{LEVELS[p.level]}</Badge>
                        {p.category && <Badge tone="blue">{p.category}</Badge>}
                      </div>
                      {p.message && <p className="mt-3 text-sm text-muted">“{p.message}”</p>}
                      <div className="mt-auto pt-4">
                        {ownCodes.has(p.id) ? (
                          <AsyncButton className="btn-ghost w-full" onClick={() => closeOwn(p)}>
                            Já encontrei · tirar do mural
                          </AsyncButton>
                        ) : (
                          <a
                            className="btn-primary w-full"
                            href={whatsappUrl(p.whatsapp, `Oi, ${p.name.split(' ')[0]}! Vi seu anúncio no mural da ${arena.name}: ${LOOKING_FOR[p.lookingFor].toLowerCase()} ${dayLabel(p.date)} às ${p.time}. Bora jogar?`)}
                            target="_blank"
                            rel="noreferrer"
                          >
                            <MessageCircle className="size-4" /> Chamar no WhatsApp
                          </a>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        )}
      </div>

      <Modal
        open={Boolean(form)}
        onClose={() => setForm(null)}
        title="Publicar no mural"
        footer={
          <AsyncButton
            className="btn-brand w-full"
            disabled={!form?.name || !form?.phone || !form?.consent}
            onClick={async () => {
              try {
                const { data } = await publicApi.post('/public/partners', {
                  ...form, category: form.category || undefined, message: form.message || undefined,
                });
                const next = [{ id: data.id, code: data.code, date: data.date }, ...own];
                setOwn(next);
                mine.save(next);
                setForm(null);
                toast.success('Anúncio publicado! Quem se interessar vai te chamar no WhatsApp.');
                list.reload();
              } catch (err) {
                toast.fromError(err);
              }
            }}
          >
            Publicar
          </AsyncButton>
        }
      >
        {form && (
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Seu nome">
              <Input autoComplete="given-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            </Field>
            <Field label="WhatsApp com DDD">
              <Input type="tel" inputMode="tel" autoComplete="tel" placeholder="(45) 99999-0000" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </Field>
            <Field label="Procuro">
              <Select value={form.lookingFor} onChange={(e) => setForm({ ...form, lookingFor: e.target.value })}>
                {Object.entries(LOOKING_FOR).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            {arena.sports.length > 1 && (
              <Field label="Esporte">
                <Select value={form.sport} onChange={(e) => setForm({ ...form, sport: e.target.value, category: '' })}>
                  {arena.sports.map((s) => (
                    <option key={s} value={s}>
                      {SPORTS[s]}
                    </option>
                  ))}
                </Select>
              </Field>
            )}
            <Field label="Nível">
              <Select value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })}>
                {Object.entries(LEVELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Categoria (opcional)">
              <Select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option value="">Qualquer</option>
                {(meta.data?.categories || [])
                  .filter((c) => c.sport === form.sport)
                  .map((c) => (
                    <option key={c.name} value={c.name}>
                      {c.name}
                    </option>
                  ))}
              </Select>
            </Field>
            <Field label="Dia">
              <Input type="date" min={todayISO()} max={addDaysISO(todayISO(), 30)} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
            </Field>
            <Field label="Horário">
              <Input type="time" step="1800" value={form.time} onChange={(e) => setForm({ ...form, time: e.target.value })} />
            </Field>
            <Field label="Recado (opcional)" className="sm:col-span-2">
              <Textarea rows={2} maxLength={280} placeholder="Ex.: jogo de esquerda, quero treinar pro circuito" value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} />
            </Field>
            <div className="sm:col-span-2">
              <Checkbox
                label="Autorizo mostrar meu nome e WhatsApp no mural para combinar o jogo."
                checked={form.consent}
                onChange={(v) => setForm({ ...form, consent: v })}
              />
              <p className="mt-1 pl-7 text-xs text-muted">O anúncio sai do mural sozinho depois do horário, ou quando você tocar em “Já encontrei”.</p>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function Chip({ on, onClick, children }) {
  return (
    <button type="button" aria-pressed={on} onClick={onClick} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold ${on ? 'bg-ink text-white' : 'bg-white ring-1 ring-line hover:ring-ink'}`}>
      {children}
    </button>
  );
}
