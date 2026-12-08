// Validação e normalização do placar de uma partida.
import { DomainError } from './errors.js';

/**
 * sets: [{ a, b }] games de cada set (ex.: um set único até 6: [{ a: 6, b: 3 }])
 * walkover: true quando um lado não compareceu; nesse caso informe winnerSide.
 */
export function normalizeResult({ sets = [], walkover = false, winnerSide } = {}, format = null) {
  if (walkover) {
    if (winnerSide !== 'A' && winnerSide !== 'B') {
      throw new DomainError('Em W.O. informe qual lado venceu.');
    }
    return { sets: [], setsA: 0, setsB: 0, gamesA: 0, gamesB: 0, winnerSide, walkover: true };
  }
  if (!Array.isArray(sets) || sets.length === 0) {
    throw new DomainError('Informe o placar de pelo menos um set.');
  }
  if (sets.length > 5) throw new DomainError('Placar com sets demais.');
  let setsA = 0;
  let setsB = 0;
  let gamesA = 0;
  let gamesB = 0;
  const clean = sets.map((s, i) => {
    const a = Number(s?.a);
    const b = Number(s?.b);
    if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a > 99 || b > 99) {
      throw new DomainError(`Placar inválido no set ${i + 1}.`);
    }
    if (a === b) throw new DomainError(`O set ${i + 1} não pode terminar empatado.`);
    if (a > b) setsA++;
    else setsB++;
    gamesA += a;
    gamesB += b;
    return { a, b };
  });
  if (setsA === setsB) {
    throw new DomainError('A partida precisa ter um vencedor: os sets estão empatados.');
  }
  if (format) validateFormat(clean, format);
  const computedWinner = setsA > setsB ? 'A' : 'B';
  if (winnerSide && winnerSide !== computedWinner) {
    throw new DomainError('O vencedor informado não confere com o placar.');
  }
  return { sets: clean, setsA, setsB, gamesA, gamesB, winnerSide: computedWinner, walkover: false };
}

const UNIT = { GAMES: 'games', POINTS: 'pontos' };

/**
 * Confere o placar com o formato da categoria.
 * format: { unit: 'GAMES'|'POINTS', setsToWin, target, lastSetTarget?, winBy }
 *  - beach tennis (GAMES, alvo 6): 6-0 a 6-4, 7-5 ou 7-6 (tie-break)
 *  - vôlei de areia / futevôlei (POINTS, alvo 21/18, vantagem 2): 21-19, 25-23; set decisivo até 15
 */
export function validateFormat(sets, format) {
  const { unit = 'GAMES', setsToWin = 1, target, lastSetTarget, winBy = unit === 'POINTS' ? 2 : 1 } = format;
  const maxSets = setsToWin * 2 - 1;
  if (sets.length > maxSets) {
    throw new DomainError(`Esta categoria é ${setsToWin === 1 ? 'em set único' : `melhor de ${maxSets} sets`}: há sets demais no placar.`);
  }
  let wonA = 0;
  let wonB = 0;
  sets.forEach((s, i) => {
    if (wonA === setsToWin || wonB === setsToWin) {
      throw new DomainError(`A partida já estava decidida antes do set ${i + 1}.`);
    }
    const deciding = setsToWin > 1 && i === maxSets - 1;
    const goal = deciding && lastSetTarget ? lastSetTarget : target;
    const w = Math.max(s.a, s.b);
    const l = Math.min(s.a, s.b);
    if (goal) {
      let ok;
      if (unit === 'GAMES') {
        // até o alvo com 2 de diferença, ou alvo+1 (7-5) e tie-break (7-6)
        ok = (w === goal && goal - l >= Math.max(winBy, 2)) || (w === goal + 1 && (l === goal - 1 || l === goal));
        if (winBy === 1) ok = ok || (w === goal && l < goal);
      } else {
        // até o alvo; empatado no fim, segue até abrir a vantagem exata
        ok = (w === goal && w - l >= winBy) || (w > goal && w - l === winBy);
      }
      if (!ok) {
        throw new DomainError(`Placar impossível no set ${i + 1} (${s.a}-${s.b}): o set vai até ${goal} ${UNIT[unit]}${unit === 'POINTS' ? ` com ${winBy} de vantagem` : ''}.`);
      }
    }
    if (s.a > s.b) wonA++;
    else wonB++;
  });
  if (wonA !== setsToWin && wonB !== setsToWin) {
    throw new DomainError(`A partida ainda não terminou: é preciso vencer ${setsToWin} set${setsToWin > 1 ? 's' : ''}.`);
  }
}
