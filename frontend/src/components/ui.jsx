// Componentes de interface reutilizados nos três painéis
import { cloneElement, isValidElement, useEffect, useId, useRef, useState } from 'react';
import { X, Loader2, ImagePlus } from 'lucide-react';
import { assetUrl, errorMessage } from '../lib/api.js';
import { initials } from '../lib/format.js';

export function Spinner({ label = 'Carregando' }) {
  return (
    <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted" role="status">
      <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {label}
    </div>
  );
}

export function ErrorBox({ message, onRetry }) {
  return (
    <div className="card flex flex-col items-start gap-3 border-red-200 bg-red-50 p-4 text-sm text-red-800" role="alert">
      {message}
      {onRetry && (
        <button type="button" className="btn-ghost btn-sm" onClick={onRetry}>
          Tentar de novo
        </button>
      )}
    </div>
  );
}

export function Empty({ title, children, action }) {
  return (
    <div className="card flex flex-col items-center gap-2 px-6 py-10 text-center">
      <p className="font-display text-base font-bold">{title}</p>
      {children && <p className="max-w-md text-sm text-muted">{children}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3 border-b border-line pb-4">
      <div>
        <h1 className="h-display text-xl sm:text-2xl">{title}</h1>
        {subtitle && <p className="mt-1 text-[13px] text-muted">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Field({ label, hint, error, children, className = '' }) {
  const id = useId();
  const child = typeof children === 'function' ? children(id) : children;
  return (
    <div className={className}>
      {label && (
        <label htmlFor={id} className="label">
          {label}
        </label>
      )}
      {typeof children === 'function' ? child : <FieldChild id={id}>{child}</FieldChild>}
      {hint && !error && <p className="mt-1 text-xs text-muted">{hint}</p>}
      {error && <p className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
    </div>
  );
}

// injeta o id no primeiro controle para o <label> funcionar
function FieldChild({ id, children }) {
  if (isValidElement(children) && !children.props.id) return cloneElement(children, { id });
  return children;
}

export function Input(props) {
  return <input className="input" {...props} />;
}
export function Select({ children, ...props }) {
  return (
    <select className="input pr-8" {...props}>
      {children}
    </select>
  );
}
export function Textarea(props) {
  return <textarea className="input min-h-24 py-2" {...props} />;
}

export function Checkbox({ label, checked, onChange, disabled }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 text-sm">
      <input type="checkbox" className="size-4 accent-[var(--arena-primary)]" checked={checked} onChange={(e) => onChange(e.target.checked)} disabled={disabled} />
      {label}
    </label>
  );
}

const TONES = {
  green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/20',
  yellow: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  red: 'bg-red-50 text-red-800 ring-red-600/20',
  blue: 'bg-sky-50 text-sky-800 ring-sky-600/20',
  gray: 'bg-stone-100 text-stone-700 ring-stone-500/20',
  brand: 'bg-brand text-white ring-brand',
};
export function Badge({ tone = 'gray', children }) {
  return <span className={`inline-flex items-center gap-1 rounded px-1.5 py-px text-[11px] leading-4 font-semibold ring-1 ring-inset ${TONES[tone]}`}>{children}</span>;
}

export function Modal({ open, onClose, title, children, footer, size = 'md' }) {
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const prev = document.activeElement;
    const onKey = (e) => e.key === 'Escape' && onClose?.();
    document.addEventListener('keydown', onKey);
    ref.current?.querySelector('input,select,textarea,button')?.focus();
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKey);
      document.body.style.overflow = '';
      prev?.focus?.();
    };
  }, [open, onClose]);
  if (!open) return null;
  const width = { sm: 'max-w-md', md: 'max-w-xl', lg: 'max-w-3xl', xl: 'max-w-5xl' }[size];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 p-0 sm:items-center sm:p-4" onMouseDown={(e) => e.target === e.currentTarget && onClose?.()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`flex max-h-[92vh] w-full ${width} flex-col rounded-t-lg border border-line bg-white shadow-xl sm:rounded-lg`}>
        <div className="flex items-center justify-between gap-3 border-b border-line px-5 py-3">
          <h2 className="font-display text-base font-bold">{title}</h2>
          <button type="button" className="rounded p-1 text-muted hover:bg-sand hover:text-ink" onClick={onClose} aria-label="Fechar">
            <X className="size-4" />
          </button>
        </div>
        <div className="overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex flex-wrap justify-end gap-2 border-t border-line bg-sand/40 px-5 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div className="mb-5 flex gap-5 overflow-x-auto border-b border-line" role="tablist">
      {tabs.map((t) => (
        <button
          key={t.value}
          type="button"
          role="tab"
          aria-selected={value === t.value}
          onClick={() => onChange(t.value)}
          className={`-mb-px shrink-0 border-b-2 px-0.5 pt-1 pb-2 text-[13px] font-semibold transition ${value === t.value ? 'border-brand-2 text-ink' : 'border-transparent text-muted hover:border-line hover:text-ink'}`}
        >
          {t.label}
          {t.count !== undefined && <span className="ml-1.5 rounded bg-sand-2 px-1 py-px text-[10px] text-muted tabular-nums">{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

export function Avatar({ name, src, size = 36, ring }) {
  const url = assetUrl(src);
  return url ? (
    <img src={url} alt="" className="shrink-0 rounded-full object-cover" style={{ width: size, height: size, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }} />
  ) : (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-full bg-brand/15 font-display font-bold text-ink"
      style={{ width: size, height: size, fontSize: size * 0.34, boxShadow: ring ? `0 0 0 2px ${ring}` : undefined }}
      aria-hidden="true"
    >
      {initials(name)}
    </span>
  );
}

/** Botão que executa uma ação assíncrona e mostra carregando */
export function AsyncButton({ onClick, children, className = 'btn-primary', confirm, ...rest }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      className={className}
      disabled={busy || rest.disabled}
      onClick={async () => {
        if (confirm && !window.confirm(confirm)) return;
        setBusy(true);
        try {
          await onClick();
        } finally {
          setBusy(false);
        }
      }}
      {...rest}
    >
      {busy && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Envio de imagem: recebe uma função que faz o upload e devolve a URL */
export function ImageUpload({ value, onUpload, label = 'Enviar imagem', round, dark, hint }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const id = useId();
  return (
    <div className="flex items-center gap-4">
      <div className={`flex size-16 shrink-0 items-center justify-center overflow-hidden border border-dashed border-line ${dark ? 'bg-ink p-2' : 'bg-sand'} ${round ? 'rounded-full' : 'rounded-md'}`}>
        {value ? <img src={assetUrl(value)} alt="" className="size-full object-contain" /> : <ImagePlus className="size-5 text-muted" aria-hidden="true" />}
      </div>
      <div>
        <label htmlFor={id} className="btn-ghost btn-sm cursor-pointer">
          {busy ? <Loader2 className="size-4 animate-spin" /> : null}
          {label}
        </label>
        <input
          id={id}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setBusy(true);
            setError(null);
            try {
              await onUpload(file);
            } catch (err) {
              setError(errorMessage(err));
            } finally {
              setBusy(false);
            }
          }}
        />
        <p className="mt-1 text-xs text-muted">{hint || 'PNG, JPG ou WEBP até 3 MB'}</p>
        {error && <p className="mt-1 text-xs font-semibold text-red-700">{error}</p>}
      </div>
    </div>
  );
}

export function Stat({ label, value, icon: Icon, tone }) {
  return (
    <div className="card p-3.5">
      <div className="flex items-center justify-between gap-2">
        <p className="eyebrow">{label}</p>
        {Icon && (
          <span className={`flex size-6 items-center justify-center rounded ${tone || 'bg-sand text-ink'}`}>
            <Icon className="size-3.5" aria-hidden="true" />
          </span>
        )}
      </div>
      <p className="mt-2 font-display text-xl font-bold tabular-nums">{value}</p>
    </div>
  );
}
