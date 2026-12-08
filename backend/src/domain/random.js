// Gerador pseudoaleatório com semente (mulberry32). Permite sorteios reprodutíveis
// nos testes e na prévia (a mesma semente gera o mesmo sorteio).

export function createRng(seed = Date.now()) {
  let t = Number(seed) >>> 0;
  return function rng() {
    t += 0x6d2b79f5;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r);
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

// Embaralhamento Fisher-Yates (não altera o array original)
export function shuffle(items, rng = Math.random) {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
