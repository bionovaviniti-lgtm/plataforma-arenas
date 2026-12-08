// Chave do mata-mata (painel e portal)
import { setsText } from '../lib/format.js';

const sideLabel = (side) => (side?.length ? side.map((r) => r.label).join(' + ') : 'A definir');

export default function Bracket({ matches, onSelect }) {
  const ko = matches.filter((m) => m.phase === 'KNOCKOUT');
  if (!ko.length) return null;
  const rounds = [...new Set(ko.map((m) => m.round))].sort((a, b) => a - b);
  return (
    <div className="overflow-x-auto pb-2">
      <div className="flex min-w-max gap-6">
        {rounds.map((r) => {
          const list = ko.filter((m) => m.round === r).sort((a, b) => a.bracketPosition - b.bracketPosition);
          return (
            <div key={r} className="flex w-60 flex-col">
              <p className="mb-3 font-display text-sm font-bold">{list[0].roundName}</p>
              <div className="flex flex-1 flex-col justify-around gap-3">
                {list.map((m) => (
                  <BracketMatch key={m.id} match={m} onSelect={onSelect} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BracketMatch({ match, onSelect }) {
  const clickable = onSelect && !match.isBye && match.sideA.length && match.sideB.length;
  const Tag = clickable ? 'button' : 'div';
  const row = (side, key) => {
    const won = match.winnerSide === key;
    return (
      <div className={`flex items-center justify-between gap-2 px-3 py-2 text-sm ${won ? 'font-bold' : 'text-ink/80'}`}>
        <span className="min-w-0 truncate">{sideLabel(side)}</span>
        {won && <span className="size-2 shrink-0 rounded-full bg-brand-2" aria-label="vencedor" />}
      </div>
    );
  };
  return (
    <Tag
      type={clickable ? 'button' : undefined}
      onClick={clickable ? () => onSelect(match) : undefined}
      className={`w-full overflow-hidden rounded-xl border bg-white text-left ${clickable ? 'border-line hover:border-brand' : 'border-line/60'} ${match.isBye ? 'opacity-60' : ''}`}
    >
      {row(match.sideA, 'A')}
      <div className="border-t border-dashed border-line" />
      {row(match.sideB, 'B')}
      <div className="flex justify-between bg-sand px-3 py-1 text-xs text-muted">
        <span>{match.isBye ? 'Avançou direto' : match.result ? setsText(match.result) : 'A jogar'}</span>
        {match.court && <span>Quadra {match.court}</span>}
      </div>
    </Tag>
  );
}
