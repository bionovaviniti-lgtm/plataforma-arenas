// Lançamento e correção de placar de uma partida
import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { api } from '../../../lib/api.js';
import { useToast } from '../../../lib/context.jsx';
import { dateTimeBR, scoreUnit, setsText } from '../../../lib/format.js';
import { Modal, Field, Input, Checkbox, Select, AsyncButton } from '../../../components/ui.jsx';

const label = (side) => side.map((r) => r.label).join(' + ');

export default function ResultModal({ match, format, onClose, onSaved }) {
  const toast = useToast();
  const maxSets = (format?.setsToWin || 1) * 2 - 1;
  const [sets, setSets] = useState([]);
  const [walkover, setWalkover] = useState(false);
  const [winnerSide, setWinnerSide] = useState('A');
  const [reason, setReason] = useState('');
  const [history, setHistory] = useState(null);

  useEffect(() => {
    if (!match) return;
    const existing = match.result?.sets || [];
    setSets(Array.from({ length: maxSets }, (_, i) => ({ a: existing[i]?.a ?? '', b: existing[i]?.b ?? '' })));
    setWalkover(Boolean(match.result?.walkover));
    setWinnerSide(match.winnerSide || 'A');
    setReason('');
    setHistory(null);
  }, [match, maxSets]);

  if (!match) return null;
  const correcting = Boolean(match.result);

  const save = async () => {
    const filled = sets.filter((s) => s.a !== '' && s.b !== '').map((s) => ({ a: Number(s.a), b: Number(s.b) }));
    const body = walkover ? { walkover: true, winnerSide } : { sets: filled };
    if (correcting) body.reason = reason;
    try {
      await api.post(`/admin/matches/${match.id}/result`, body);
      toast.success(correcting ? 'Resultado corrigido' : 'Resultado lançado');
      onSaved();
    } catch (err) {
      toast.fromError(err);
    }
  };

  const clear = async () => {
    if (!reason.trim()) return toast.error('Informe o motivo para apagar o resultado.');
    try {
      await api.delete(`/admin/matches/${match.id}/result`, { data: { reason } });
      toast.success('Resultado apagado');
      onSaved();
    } catch (err) {
      toast.fromError(err);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={correcting ? 'Corrigir resultado' : 'Lançar resultado'}
      footer={
        <>
          {correcting && (
            <AsyncButton className="btn-ghost mr-auto text-red-700" onClick={clear}>
              Apagar resultado
            </AsyncButton>
          )}
          <button type="button" className="btn-ghost" onClick={onClose}>
            Cancelar
          </button>
          <AsyncButton onClick={save} disabled={correcting && !reason.trim()}>
            Salvar placar
          </AsyncButton>
        </>
      }
    >
      <p className="mb-4 text-sm text-muted">
        {match.roundName}
        {format && ` · ${format.setsToWin === 1 ? 'set único' : `melhor de ${maxSets}`} até ${format.target} ${scoreUnit(format)}`}
      </p>
      {!walkover && (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th className="pb-2 text-left text-xs font-semibold text-muted">Dupla</th>
                {sets.map((_, i) => (
                  <th key={i} className="pb-2 text-center text-xs font-semibold text-muted">
                    Set {i + 1}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {['a', 'b'].map((k) => (
                <tr key={k}>
                  <td className="py-1 pr-3 font-semibold">{label(k === 'a' ? match.sideA : match.sideB)}</td>
                  {sets.map((s, i) => (
                    <td key={i} className="px-1 py-1">
                      <input
                        className="input w-16 text-center font-display text-lg font-bold"
                        inputMode="numeric"
                        aria-label={`Set ${i + 1}, ${label(k === 'a' ? match.sideA : match.sideB)}`}
                        value={s[k]}
                        onChange={(e) => {
                          const v = e.target.value.replace(/\D/g, '').slice(0, 2);
                          setSets(sets.map((x, j) => (j === i ? { ...x, [k]: v } : x)));
                        }}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          {maxSets > 1 && <p className="mt-2 text-xs text-muted">Deixe em branco os sets que não foram jogados.</p>}
        </div>
      )}
      <div className="mt-4 flex flex-wrap items-end gap-4">
        <Checkbox label="W.O. (uma dupla não compareceu)" checked={walkover} onChange={setWalkover} />
        {walkover && (
          <Field label="Vencedor por W.O." className="min-w-56 flex-1">
            <Select value={winnerSide} onChange={(e) => setWinnerSide(e.target.value)}>
              <option value="A">{label(match.sideA)}</option>
              <option value="B">{label(match.sideB)}</option>
            </Select>
          </Field>
        )}
      </div>
      {correcting && (
        <Field label="Motivo da correção" className="mt-4" hint="Obrigatório. Fica no histórico da partida.">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: placar lançado invertido" />
        </Field>
      )}
      {correcting && (
        <div className="mt-4">
          {history ? (
            <ul className="divide-y divide-line rounded-xl border border-line text-sm">
              {history.map((h) => (
                <li key={h.id} className="flex flex-wrap justify-between gap-2 px-3 py-2">
                  <span className={h.current ? 'font-semibold' : 'text-muted line-through'}>{setsText(h)}</span>
                  <span className="text-xs text-muted">
                    {h.recordedBy?.name || '—'} · {dateTimeBR(h.createdAt)}
                    {h.reason ? ` · ${h.reason}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <button type="button" className="btn-ghost btn-sm" onClick={async () => setHistory((await api.get(`/admin/matches/${match.id}/history`)).data)}>
              <History className="size-3.5" /> Ver histórico do placar
            </button>
          )}
        </div>
      )}
    </Modal>
  );
}
