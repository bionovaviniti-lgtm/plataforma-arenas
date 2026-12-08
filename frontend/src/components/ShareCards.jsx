// Artes para Instagram geradas com a identidade da arena (exportadas como PNG).
// Todas são desenhadas em tamanho real (1080 px de largura) e mostradas reduzidas na tela.
import { forwardRef } from 'react';
import { toPng } from 'html-to-image';
import { assetUrl } from '../lib/api.js';
import { darken } from '../lib/context.jsx';
import { initials } from '../lib/format.js';

export async function exportPng(node, filename) {
  const dataUrl = await toPng(node, { pixelRatio: 1, cacheBust: true });
  const a = document.createElement('a');
  a.href = dataUrl;
  a.download = filename;
  a.click();
}

export const SIZES = { post: { w: 1080, h: 1080 }, story: { w: 1080, h: 1920 } };

/** Moldura comum: fundo escuro com as linhas da quadra, logo e rodapé da arena */
export const Frame = forwardRef(function Frame({ arena, format = 'post', children, eyebrow, title }, ref) {
  const { w, h } = SIZES[format];
  const ink = darken(arena.primaryColor || '#2B7769', 0.55);
  return (
    <div
      ref={ref}
      style={{ width: w, height: h, background: ink, color: '#fff', fontFamily: 'Figtree, sans-serif', position: 'relative', overflow: 'hidden', display: 'flex', flexDirection: 'column', padding: 80, boxSizing: 'border-box' }}
    >
      <div style={{ position: 'absolute', inset: 40, border: `3px solid ${arena.accentColor}33`, borderRadius: 8 }} />
      <div style={{ position: 'absolute', left: 40, right: 40, top: '58%', borderTop: `4px dashed ${arena.accentColor}44` }} />
      <div style={{ position: 'absolute', top: 40, bottom: 40, left: '50%', borderLeft: '3px solid #ffffff10' }} />
      <div style={{ position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        {/* a logo cadastrada é a versão para fundo escuro: vai direto sobre o card; sem logo, o nome vai numa etiqueta clara */}
        <div style={arena.logoUrl ? { display: 'flex', alignItems: 'center' } : { background: '#F6F1E3', borderRadius: 22, padding: '16px 24px', display: 'flex', alignItems: 'center' }}>
          {arena.logoUrl ? (
            <img src={assetUrl(arena.logoUrl)} alt="" style={{ height: 72, maxWidth: 340, objectFit: 'contain' }} crossOrigin="anonymous" />
          ) : (
            <span style={{ fontFamily: 'Unbounded', fontWeight: 800, fontSize: 32, color: ink }}>{arena.name}</span>
          )}
        </div>
        {arena.instagram && <span style={{ fontSize: 30, fontWeight: 700, color: arena.accentColor }}>{arena.instagram}</span>}
      </div>
      <div style={{ position: 'relative', marginTop: 70 }}>
        {eyebrow && <p style={{ margin: 0, fontSize: 34, fontWeight: 700, color: arena.accentColor }}>{eyebrow}</p>}
        {title && <h1 style={{ margin: '10px 0 0', fontFamily: 'Unbounded', fontWeight: 800, fontSize: 76, lineHeight: 1.02, letterSpacing: -1 }}>{title}</h1>}
      </div>
      <div style={{ position: 'relative', flex: 1, display: 'flex', flexDirection: 'column', marginTop: 50 }}>{children}</div>
    </div>
  );
});

function Ball({ name, photo, size, color, ink }) {
  const url = assetUrl(photo);
  return url ? (
    <img src={url} alt="" crossOrigin="anonymous" style={{ width: size, height: size, borderRadius: '50%', objectFit: 'cover', boxShadow: `0 0 0 6px ${color}` }} />
  ) : (
    <span style={{ width: size, height: size, borderRadius: '50%', background: color, color: ink, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontFamily: 'Unbounded', fontWeight: 800, fontSize: size * 0.34 }}>
      {initials(name)}
    </span>
  );
}

export const RankingPost = forwardRef(function RankingPost({ arena, category, circuit, rows, format }, ref) {
  const ink = darken(arena.primaryColor, 0.55);
  return (
    <Frame ref={ref} arena={arena} format={format} eyebrow={`Ranking ${circuit || ''}`.trim()} title={category}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {rows.slice(0, format === 'story' ? 12 : 7).map((r, i) => (
          <div key={r.athleteId} style={{ display: 'flex', alignItems: 'center', gap: 24, background: i < 3 ? '#ffffff14' : 'transparent', borderRadius: 20, padding: '12px 22px' }}>
            <span style={{ width: 70, fontFamily: 'Unbounded', fontWeight: 800, fontSize: 44, color: i === 0 ? arena.secondaryColor : arena.accentColor }}>{r.position}º</span>
            <Ball name={r.athlete.fullName} photo={r.athlete.photoUrl} size={66} color={arena.accentColor} ink={ink} />
            <span style={{ flex: 1, fontSize: 38, fontWeight: 700 }}>{r.athlete.nickname || r.athlete.fullName}</span>
            <span style={{ fontFamily: 'Unbounded', fontWeight: 700, fontSize: 38 }}>{r.totalPoints}</span>
          </div>
        ))}
      </div>
    </Frame>
  );
});

export const ChampionsPost = forwardRef(function ChampionsPost({ arena, stage, category, podium, format }, ref) {
  const ink = darken(arena.primaryColor, 0.55);
  const colors = [arena.secondaryColor, arena.accentColor, '#A9CFC6'];
  return (
    <Frame ref={ref} arena={arena} format={format} eyebrow={`${stage} · ${category}`} title="Campeões">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 28, marginTop: 10 }}>
        {podium.slice(0, 3).map((p, i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 28, background: i === 0 ? colors[0] : '#ffffff12', color: i === 0 ? ink : '#fff', borderRadius: 28, padding: '26px 32px' }}>
            <span style={{ fontFamily: 'Unbounded', fontWeight: 800, fontSize: 64, width: 110 }}>{p.placement}º</span>
            <div style={{ display: 'flex', gap: 12 }}>
              {p.athletes.map((a) => (
                <Ball key={a.id} name={a.fullName} photo={a.photoUrl} size={86} color={i === 0 ? '#F6F1E3' : colors[i]} ink={ink} />
              ))}
            </div>
            <span style={{ flex: 1, fontSize: 40, fontWeight: 800, lineHeight: 1.15 }}>{p.label}</span>
          </div>
        ))}
      </div>
    </Frame>
  );
});

export const ResultsPost = forwardRef(function ResultsPost({ arena, title, eyebrow, matches, format }, ref) {
  return (
    <Frame ref={ref} arena={arena} format={format} eyebrow={eyebrow} title={title}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
        {matches.slice(0, format === 'story' ? 9 : 5).map((m) => (
          <div key={m.id} style={{ background: '#ffffff12', borderRadius: 22, padding: '18px 26px', display: 'flex', flexDirection: 'column', gap: 6 }}>
            {['A', 'B'].map((k) => (
              <div key={k} style={{ display: 'flex', justifyContent: 'space-between', fontSize: 34, fontWeight: m.winnerSide === k ? 800 : 500, opacity: m.winnerSide === k ? 1 : 0.75 }}>
                <span>{(k === 'A' ? m.sideA : m.sideB).map((r) => r.label).join(' + ')}</span>
                <span style={{ fontFamily: 'Unbounded', fontWeight: 700, color: m.winnerSide === k ? arena.accentColor : '#fff' }}>
                  {m.result?.walkover ? (m.winnerSide === k ? 'W.O.' : '') : (m.result?.sets || []).map((s) => (k === 'A' ? s.a : s.b)).join(' ')}
                </span>
              </div>
            ))}
          </div>
        ))}
      </div>
    </Frame>
  );
});

/** Story que o atleta gera para postar o próprio resultado */
export const AthleteStory = forwardRef(function AthleteStory({ arena, athlete, headline, subtitle, stats, partner }, ref) {
  const ink = darken(arena.primaryColor, 0.55);
  return (
    <Frame ref={ref} arena={arena} format="story" eyebrow={subtitle} title={headline}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 36, marginTop: 60 }}>
        <Ball name={athlete.fullName} photo={athlete.photoUrl} size={300} color={arena.secondaryColor} ink={ink} />
        <p style={{ margin: 0, fontFamily: 'Unbounded', fontWeight: 800, fontSize: 64, textAlign: 'center' }}>{athlete.nickname || athlete.fullName}</p>
        {partner && <p style={{ margin: 0, fontSize: 38, color: '#ffffffcc' }}>com {partner}</p>}
        <div style={{ display: 'flex', gap: 24, marginTop: 30 }}>
          {stats.map((s) => (
            <div key={s.label} style={{ background: '#F6F1E3', color: ink, borderRadius: 28, padding: '28px 36px', minWidth: 230, textAlign: 'center' }}>
              <p style={{ margin: 0, fontFamily: 'Unbounded', fontWeight: 800, fontSize: 64 }}>{s.value}</p>
              <p style={{ margin: '6px 0 0', fontSize: 28, fontWeight: 600 }}>{s.label}</p>
            </div>
          ))}
        </div>
      </div>
      <p style={{ marginTop: 'auto', textAlign: 'center', fontSize: 30, color: '#ffffffaa' }}>Resultados e ranking no portal da {arena.name}</p>
    </Frame>
  );
});

/** Mostra a arte reduzida na tela, mantendo o nó em tamanho real para exportar */
export function Preview({ format = 'post', scale = 0.32, children }) {
  const { w, h } = SIZES[format];
  return (
    <div style={{ width: w * scale, height: h * scale, overflow: 'hidden', borderRadius: 16 }} className="shadow-lg">
      <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left', width: w, height: h }}>{children}</div>
    </div>
  );
}
