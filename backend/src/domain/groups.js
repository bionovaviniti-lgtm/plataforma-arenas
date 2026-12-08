// Formação de grupos: tamanhos equilibrados, sorteio, cabeças de chave e validação manual.
import { DomainError } from './errors.js';
import { createRng, shuffle } from './random.js';
import { isRotatingSizeSupported } from './rotating.js';

// Nome do grupo pelo índice: 0 -> A, 25 -> Z, 26 -> AA
export function groupName(index) {
  let name = '';
  let n = index;
  do {
    name = String.fromCharCode(65 + (n % 26)) + name;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return name;
}

/**
 * Define quantos grupos criar e o tamanho de cada um.
 * Regras:
 *  - os tamanhos diferem no máximo em 1 participante (nunca grupos desnecessariamente desiguais);
 *  - todos ficam entre minSize e maxSize;
 *  - escolhe a divisão cujos grupos ficam mais perto do tamanho alvo (empate: grupos iguais, depois maiores);
 *  - em duplas rotativas, cada grupo precisa ter um tamanho com tabela de rodízio (4, 5, 8, 9...).
 */
export function planGroupSizes(total, { target = 4, minSize = 3, maxSize = 5, rotating = false } = {}) {
  if (!Number.isInteger(total) || total < 2) {
    throw new DomainError('São necessários pelo menos 2 participantes para formar grupos.');
  }
  if (minSize < 2 || maxSize < minSize) {
    throw new DomainError('Configuração de tamanho de grupo inválida.');
  }
  const candidates = [];
  for (let k = 1; k <= total; k++) {
    const base = Math.floor(total / k);
    const extra = total % k;
    const smallest = base;
    const largest = extra > 0 ? base + 1 : base;
    if (smallest < minSize || largest > maxSize) continue;
    const sizes = Array.from({ length: k }, (_, i) => (i < extra ? base + 1 : base));
    if (rotating && !sizes.every(isRotatingSizeSupported)) continue;
    const distance = sizes.reduce((sum, size) => sum + Math.abs(size - target), 0);
    candidates.push({ k, sizes, distance, uneven: extra > 0 ? 1 : 0 });
  }
  if (candidates.length === 0) {
    const hint = rotating
      ? 'Em duplas rotativas cada grupo precisa ter 4, 5, 8 ou 9 atletas.'
      : `Os grupos precisam ter entre ${minSize} e ${maxSize} participantes.`;
    throw new DomainError(`Não é possível dividir ${total} participantes em grupos válidos. ${hint}`, {
      code: 'INVALID_GROUP_SIZE',
    });
  }
  // mais perto do alvo; empate -> grupos iguais; empate -> menos grupos (grupos maiores)
  candidates.sort((x, y) => x.distance - y.distance || x.uneven - y.uneven || x.k - y.k);
  return candidates[0].sizes;
}

/** Sorteio puramente aleatório. participants: [{ id, ... }] */
export function distributeRandom(participants, sizes, { seed } = {}) {
  assertSizesMatch(participants.length, sizes);
  const rng = createRng(seed);
  const shuffled = shuffle(participants, rng);
  const groups = sizes.map(() => []);
  let cursor = 0;
  sizes.forEach((size, g) => {
    groups[g] = shuffled.slice(cursor, cursor + size);
    cursor += size;
  });
  return groups;
}

/**
 * Distribuição equilibrada por cabeças de chave.
 * participants deve vir ordenado do mais forte para o mais fraco (ranking anterior / seed).
 * Os participantes são divididos em potes (um por "linha" dos grupos). O pote 1 tem os
 * cabeças de chave, um em cada grupo, em ordem; os demais potes são sorteados entre os grupos
 * que ainda têm vaga, garantindo que dois cabeças de chave nunca caiam juntos.
 */
export function distributeSeeded(participants, sizes, { seed } = {}) {
  assertSizesMatch(participants.length, sizes);
  const rng = createRng(seed);
  const k = sizes.length;
  const groups = sizes.map(() => []);
  const maxSize = Math.max(...sizes);
  let cursor = 0;
  for (let row = 0; row < maxSize; row++) {
    const openGroups = groups.map((_, g) => g).filter((g) => groups[g].length < sizes[g] && groups[g].length === row);
    const pot = participants.slice(cursor, cursor + openGroups.length);
    cursor += pot.length;
    // primeira linha: cabeça 1 no grupo A, cabeça 2 no B... ; demais linhas: sorteadas
    const order = row === 0 ? openGroups : shuffle(openGroups, rng);
    pot.forEach((p, i) => groups[order[i]].push(p));
  }
  if (cursor !== participants.length || groups.some((g, i) => g.length !== sizes[i])) {
    throw new DomainError('Falha ao distribuir os cabeças de chave.');
  }
  return groups.slice(0, k);
}

/**
 * Valida grupos montados manualmente (ou ajustados após a prévia).
 * groups: [[registrationId, ...], ...]  allIds: ids de todas as inscrições ativas
 */
export function validateManualGroups(groups, allIds, { minSize = 2, maxSize = 8, rotating = false } = {}) {
  if (!Array.isArray(groups) || groups.length === 0) {
    throw new DomainError('Informe ao menos um grupo.');
  }
  const seen = new Set();
  groups.forEach((g, i) => {
    if (!Array.isArray(g) || g.length < minSize) {
      throw new DomainError(`O grupo ${groupName(i)} precisa ter pelo menos ${minSize} participantes.`);
    }
    if (g.length > maxSize) {
      throw new DomainError(`O grupo ${groupName(i)} tem mais de ${maxSize} participantes.`);
    }
    if (rotating && !isRotatingSizeSupported(g.length)) {
      throw new DomainError(`O grupo ${groupName(i)} tem ${g.length} atletas; em duplas rotativas use 4, 5, 8 ou 9.`);
    }
    g.forEach((id) => {
      if (seen.has(id)) throw new DomainError('Um participante foi colocado em mais de um grupo.');
      seen.add(id);
    });
  });
  const expected = new Set(allIds);
  const missing = [...expected].filter((id) => !seen.has(id));
  const unknown = [...seen].filter((id) => !expected.has(id));
  if (unknown.length) throw new DomainError('Há participantes nos grupos que não estão inscritos nesta categoria.');
  if (missing.length) {
    throw new DomainError(`${missing.length} participante(s) inscrito(s) ficaram fora dos grupos.`, {
      details: { missing },
    });
  }
  return true;
}

function assertSizesMatch(count, sizes) {
  const sum = sizes.reduce((a, b) => a + b, 0);
  if (sum !== count) throw new DomainError('A soma dos tamanhos dos grupos não confere com os inscritos.');
}
