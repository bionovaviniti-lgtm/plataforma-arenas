// Duplas rotativas ("rei da praia"): cada atleta joga ao lado de todos os outros do grupo
// exatamente uma vez. Isso só fecha quando o número de parcerias n(n-1)/2 é par,
// ou seja, grupos de 4, 5, 8, 9, 12, 13...
import { DomainError } from './errors.js';

export function isRotatingSizeSupported(n) {
  return n >= 4 && (n % 4 === 0 || n % 4 === 1) && n <= 13;
}

/**
 * ids: atletas do grupo
 * retorna [{ round, a1, a2, b1, b2 }] onde (a1,a2) jogam contra (b1,b2)
 */
export function rotatingSchedule(ids) {
  const n = ids.length;
  if (!isRotatingSizeSupported(n)) {
    throw new DomainError(`Duplas rotativas exigem grupos de 4, 5, 8 ou 9 atletas (recebido: ${n}).`);
  }
  if (new Set(ids).size !== n) throw new DomainError('Atleta repetido no grupo.');

  const pairs = [];
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) pairs.push([i, j]);
  const used = new Array(pairs.length).fill(false);
  const matches = [];

  // busca com retrocesso: casa cada parceria livre com outra parceria disjunta
  function solve() {
    const first = used.indexOf(false);
    if (first === -1) return true;
    used[first] = true;
    const [p, q] = pairs[first];
    for (let k = first + 1; k < pairs.length; k++) {
      if (used[k]) continue;
      const [r, s] = pairs[k];
      if (r === p || r === q || s === p || s === q) continue;
      used[k] = true;
      matches.push([pairs[first], pairs[k]]);
      if (solve()) return true;
      matches.pop();
      used[k] = false;
    }
    used[first] = false;
    return false;
  }
  if (!solve()) throw new DomainError('Não foi possível montar o rodízio de parceiros.');

  // rodadas: agrupa partidas sem atletas em comum
  const scheduled = [];
  const remaining = [...matches];
  let round = 0;
  while (remaining.length) {
    round++;
    const busy = new Set();
    for (let i = 0; i < remaining.length; ) {
      const [[a1, a2], [b1, b2]] = remaining[i];
      const players = [a1, a2, b1, b2];
      if (players.some((p) => busy.has(p))) {
        i++;
        continue;
      }
      players.forEach((p) => busy.add(p));
      scheduled.push({ round, a1: ids[a1], a2: ids[a2], b1: ids[b1], b2: ids[b2] });
      remaining.splice(i, 1);
    }
  }
  return scheduled;
}

export function rotatingPairingKey(groupKey, m) {
  const a = [m.a1, m.a2].sort((x, y) => x - y).join('+');
  const b = [m.b1, m.b2].sort((x, y) => x - y).join('+');
  const [x, y] = [a, b].sort();
  return `G${groupKey}:${x}-${y}`;
}
