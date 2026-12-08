import { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Printer } from 'lucide-react';
import { useAuth } from '../../lib/context.jsx';
import { arenaSlug, assetUrl } from '../../lib/api.js';
import { PageHeader, Field, Textarea } from '../../components/ui.jsx';

// Endereço do cardápio de cada mesa/quadra (o local vem preenchido no pedido)
const menuUrl = (location) => {
  const url = new URL('/cardapio', window.location.origin);
  url.searchParams.set('local', location);
  if (!import.meta.env.VITE_PLATFORM_DOMAIN && arenaSlug) url.searchParams.set('arena', arenaSlug);
  return url.toString();
};

function Qr({ text }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    QRCode.toDataURL(text, { width: 480, margin: 1 }).then(setSrc);
  }, [text]);
  return src ? <img src={src} alt="" className="size-40" /> : <div className="size-40" />;
}

export default function QrCodes() {
  const { arena } = useAuth();
  const [lines, setLines] = useState('Mesa 1\nMesa 2\nMesa 3\nQuadra 1\nQuadra 2');
  const places = lines.split('\n').map((s) => s.trim()).filter(Boolean);
  return (
    <>
      <PageHeader
        title="QR codes das mesas"
        subtitle="Imprima e cole nas mesas e quadras. O cliente aponta a câmera e o pedido já sai com o local certo."
        actions={
          <button type="button" className="btn-primary" onClick={() => window.print()}>
            <Printer className="size-4" /> Imprimir
          </button>
        }
      />
      <div className="mb-6 max-w-md print:hidden">
        <Field label="Locais (um por linha)">
          <Textarea rows={6} value={lines} onChange={(e) => setLines(e.target.value)} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 print:grid-cols-3">
        {places.map((p) => (
          <div key={p} className="card flex break-inside-avoid flex-col items-center gap-2 p-4 text-center">
            <div className="flex w-full justify-center rounded-xl bg-ink px-3 py-2 text-white print:[print-color-adjust:exact]">
              {arena.logoUrl ? <img src={assetUrl(arena.logoUrl)} alt={arena.name} className="h-7 max-w-36 object-contain" /> : <p className="font-display text-sm font-bold">{arena.name}</p>}
            </div>
            <Qr text={menuUrl(p)} />
            <p className="font-display text-lg font-bold">{p}</p>
            <p className="text-xs text-muted">Aponte a câmera para pedir</p>
          </div>
        ))}
      </div>
    </>
  );
}
