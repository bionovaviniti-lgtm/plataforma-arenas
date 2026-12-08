import { useState } from 'react';
import { Trash2, UserPlus, ListPlus, Lock } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { useToast } from '../../../lib/context.jsx';
import AthletePicker from '../../../components/AthletePicker.jsx';
import { Empty, Field, Textarea, AsyncButton, Avatar } from '../../../components/ui.jsx';

export default function Registrations({ board, canEdit, onChange }) {
  const toast = useToast();
  const sc = board.stageCategory;
  const rotating = sc.participantType === 'ROTATING';
  const editable = canEdit && sc.status === 'REGISTRATION';
  const [a1, setA1] = useState(null);
  const [a2, setA2] = useState(null);
  const [lines, setLines] = useState('');
  const busyIds = board.registrations.flatMap((r) => r.athletes.map((a) => a.id));

  const add = async () => {
    try {
      await api.post(`/admin/stages/categories/${sc.id}/registrations`, { athlete1Id: a1.id, athlete2Id: rotating ? null : a2?.id });
      setA1(null);
      setA2(null);
      toast.success(rotating ? 'Atleta inscrito' : 'Dupla inscrita');
      onChange();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-display text-base font-bold">
            {board.registrations.length} {rotating ? 'atleta(s)' : 'dupla(s)'} inscrita(s)
          </h3>
          {!editable && sc.status !== 'REGISTRATION' && (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <Lock className="size-3.5" aria-hidden="true" /> Grupos já gerados
            </span>
          )}
        </div>
        {board.registrations.length === 0 ? (
          <Empty title="Ninguém inscrito ainda">As inscrições são feitas fora do sistema: lance aqui {rotating ? 'os atletas confirmados' : 'as duplas confirmadas'}.</Empty>
        ) : (
          <ul className="card divide-y divide-line">
            {board.registrations.map((r, i) => (
              <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                <span className="w-6 text-xs font-semibold text-muted">{i + 1}</span>
                <div className="flex -space-x-2">
                  {r.athletes.map((a) => (
                    <Avatar key={a.id} name={a.fullName} src={a.photoUrl} size={30} ring="#fff" />
                  ))}
                </div>
                <span className="min-w-0 flex-1 truncate text-sm font-semibold">{r.label}</span>
                <label className="flex items-center gap-1.5 text-xs text-muted">
                  Cabeça
                  <input
                    className="input w-14 min-h-8 px-2 text-center"
                    inputMode="numeric"
                    defaultValue={r.seed ?? ''}
                    disabled={!canEdit}
                    aria-label={`Cabeça de chave de ${r.label}`}
                    onBlur={async (e) => {
                      const seed = e.target.value ? Number(e.target.value) : null;
                      if (seed === r.seed) return;
                      try {
                        await api.put(`/admin/stages/registrations/${r.id}`, { seed });
                        onChange();
                      } catch (err) {
                        toast.fromError(err);
                      }
                    }}
                  />
                </label>
                {editable && (
                  <AsyncButton
                    className="rounded-lg p-2 text-muted hover:bg-sand hover:text-red-700"
                    aria-label={`Remover ${r.label}`}
                    confirm={`Remover ${r.label}?`}
                    onClick={async () => {
                      try {
                        await api.delete(`/admin/stages/registrations/${r.id}`);
                        onChange();
                      } catch (err) {
                        toast.fromError(err);
                      }
                    }}
                  >
                    <Trash2 className="size-4" />
                  </AsyncButton>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-2 text-xs text-muted">Cabeça de chave: 1 é o mais forte. Sem número, o sistema usa os pontos do ranking do circuito.</p>
      </section>

      {editable && (
        <aside className="flex flex-col gap-4">
          <div className="card p-4">
            <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold">
              <UserPlus className="size-4" aria-hidden="true" /> {rotating ? 'Inscrever atleta' : 'Inscrever dupla'}
            </h3>
            <div className="flex flex-col gap-3">
              <AthletePicker label={rotating ? 'Atleta' : 'Atleta 1'} value={a1} onChange={setA1} exclude={[...busyIds, a2?.id].filter(Boolean)} />
              {!rotating && <AthletePicker label="Atleta 2" value={a2} onChange={setA2} exclude={[...busyIds, a1?.id].filter(Boolean)} />}
              <AsyncButton onClick={add} disabled={!a1 || (!rotating && !a2)}>
                Inscrever
              </AsyncButton>
            </div>
          </div>
          <div className="card p-4">
            <h3 className="mb-3 flex items-center gap-2 font-display text-sm font-bold">
              <ListPlus className="size-4" aria-hidden="true" /> Colar lista
            </h3>
            <Field hint={rotating ? 'Um atleta por linha.' : 'Uma dupla por linha, no formato "Ana Souza / Bia Lima". Nomes novos viram atletas.'}>
              <Textarea rows={6} value={lines} onChange={(e) => setLines(e.target.value)} placeholder={rotating ? 'Ana Souza\nBia Lima' : 'Ana Souza / Bia Lima\nCarla Dias / Duda Melo'} aria-label="Lista de inscritos" />
            </Field>
            <AsyncButton
              className="btn-ghost mt-3 w-full"
              disabled={!lines.trim()}
              onClick={async () => {
                try {
                  const { data } = await api.post(`/admin/stages/categories/${sc.id}/registrations/bulk`, { lines: lines.split('\n').map((l) => l.trim()).filter(Boolean) });
                  toast.success(`${data.length} inscrição(ões) lançada(s)`);
                  setLines('');
                  onChange();
                } catch (err) {
                  toast.fromError(err);
                }
              }}
            >
              Lançar lista
            </AsyncButton>
          </div>
        </aside>
      )}
    </div>
  );
}
