// Todos contra todos (método do círculo). Gera n(n-1)/2 confrontos, organizados em rodadas
// em que ninguém joga duas vezes na mesma rodada.
import { DomainError } from './errors.js';

export function matchCount(n) {
  return (n * (n - 1)) / 2;
}

/**
 * ids: participantes do grupo (inscrições)
 * retorna [{ round, a, b }]
 */
export function roundRobin(ids) {
  if (new Set(ids).size !== ids.length) throw new DomainError('Participante repetido no grupo.');
  if (ids.length < 2) return [];
  const list = [...ids];
  if (list.length % 2 === 1) list.push(null); // folga
  const n = list.length;
  const rounds = n - 1;
  const half = n / 2;
  const fixed = list[0];
  let rotating = list.slice(1);
  const matches = [];
  for (let r = 0; r < rounds; r++) {
    const current = [fixed, ...rotating];
    for (let i = 0; i < half; i++) {
      const a = current[i];
      const b = current[n - 1 - i];
      if (a !== null && b !== null) {
        // ordem estável: o participante que aparece antes no grupo fica no lado A
        const [x, y] = ids.indexOf(a) < ids.indexOf(b) ? [a, b] : [b, a];
        matches.push({ round: r + 1, a: x, b: y });
      }
    }
    rotating = [rotating[rotating.length - 1], ...rotating.slice(0, -1)];
  }
  if (matches.length !== matchCount(ids.length)) {
    throw new DomainError('Falha ao gerar os confrontos do grupo.');
  }
  return matches;
}

// Chave única de um confronto (independe da ordem dos lados)
export function pairingKey(parts) {
  return parts.join(':');
}

export function groupPairingKey(groupKey, a, b) {
  const [x, y] = [a, b].sort((m, n) => m - n);
  return `G${groupKey}:${x}-${y}`;
}
