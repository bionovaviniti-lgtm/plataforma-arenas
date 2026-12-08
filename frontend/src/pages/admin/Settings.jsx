import { useState } from 'react';
import { api } from '../../lib/api.js';
import { useAuth, useLoad, useToast, applyArenaTheme } from '../../lib/context.jsx';
import { PageHeader, Spinner, ErrorBox, Field, Input, Checkbox, AsyncButton, ImageUpload } from '../../components/ui.jsx';
import { uploadImage } from './Athletes.jsx';

export default function Settings() {
  const toast = useToast();
  const { refresh, hasModule } = useAuth();
  const { data, loading, error, reload } = useLoad(() => api.get('/admin/settings').then((r) => r.data), []);
  const [form, setForm] = useState(null);
  if (loading) return <Spinner />;
  if (error) return <ErrorBox message={error} onRetry={reload} />;
  const f = form || {
    name: data.name, logoUrl: data.logoUrl || '', primaryColor: data.primaryColor, secondaryColor: data.secondaryColor, accentColor: data.accentColor,
    instagram: data.instagram || '', whatsapp: data.whatsapp || '', city: data.city || '', address: data.address || '',
    bookingSettings: { ...data.bookingSettings }, menuSettings: { ...data.menuSettings },
  };
  const set = (patch) => {
    const next = { ...f, ...patch };
    setForm(next);
    applyArenaTheme(next); // prévia das cores na hora
  };
  const bs = f.bookingSettings;

  return (
    <>
      <PageHeader title="Dados e identidade da arena" subtitle={`Endereço do portal: ${data.slug}. Plano e módulos são definidos pela plataforma.`} />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card flex flex-col gap-4 p-5">
          <h2 className="font-display text-base font-bold">Identidade visual</h2>
          <ImageUpload dark hint="Use a versão da logo para fundo escuro (PNG transparente)." value={f.logoUrl} label="Enviar logo" onUpload={async (file) => set({ logoUrl: await uploadImage(file) })} />
          <Field label="Nome da arena">
            <Input value={f.name} onChange={(e) => set({ name: e.target.value })} />
          </Field>
          <div className="grid grid-cols-3 gap-3">
            {[
              ['primaryColor', 'Cor principal'],
              ['secondaryColor', 'Destaque'],
              ['accentColor', 'Apoio'],
            ].map(([k, label]) => (
              <Field key={k} label={label}>
                <div className="flex items-center gap-2">
                  <input type="color" className="h-10 w-12 cursor-pointer rounded-lg border border-line" value={f[k]} onChange={(e) => set({ [k]: e.target.value.toUpperCase() })} aria-label={label} />
                  <span className="font-mono text-xs text-muted">{f[k]}</span>
                </div>
              </Field>
            ))}
          </div>
          <div className="flex h-14 overflow-hidden rounded-xl" aria-hidden="true">
            <div className="flex-[3] bg-ink" />
            <div className="flex-[2] bg-brand" />
            <div className="flex-1 bg-brand-2" />
            <div className="flex-1 bg-accent" />
          </div>
        </section>
        <section className="card flex flex-col gap-4 p-5">
          <h2 className="font-display text-base font-bold">Contato</h2>
          <Field label="Instagram">
            <Input value={f.instagram} onChange={(e) => set({ instagram: e.target.value })} placeholder="@suaarena" />
          </Field>
          <Field label="WhatsApp">
            <Input value={f.whatsapp} onChange={(e) => set({ whatsapp: e.target.value })} placeholder="(45) 99999-0000" />
          </Field>
          <Field label="Cidade">
            <Input value={f.city} onChange={(e) => set({ city: e.target.value })} />
          </Field>
          <Field label="Endereço">
            <Input value={f.address} onChange={(e) => set({ address: e.target.value })} />
          </Field>
        </section>
        {hasModule('bookings') && (
          <section className="card grid gap-4 p-5 sm:grid-cols-2">
            <h2 className="font-display text-base font-bold sm:col-span-2">Reservas pelo portal</h2>
            <Field label="Antecedência mínima (minutos)">
              <Input type="number" min="0" value={bs.minAdvanceMinutes} onChange={(e) => set({ bookingSettings: { ...bs, minAdvanceMinutes: e.target.value } })} />
            </Field>
            <Field label="Reservar até quantos dias à frente">
              <Input type="number" min="1" value={bs.maxDaysAhead} onChange={(e) => set({ bookingSettings: { ...bs, maxDaysAhead: e.target.value } })} />
            </Field>
            <Field label="Cancelamento online até (horas antes)">
              <Input type="number" min="0" value={bs.cancelUntilHours} onChange={(e) => set({ bookingSettings: { ...bs, cancelUntilHours: e.target.value } })} />
            </Field>
            <Field label="Reservas em aberto por telefone">
              <Input type="number" min="1" value={bs.maxActivePerPhone} onChange={(e) => set({ bookingSettings: { ...bs, maxActivePerPhone: e.target.value } })} />
            </Field>
            <Checkbox label="A arena confirma cada reserva antes de valer" checked={bs.requireConfirmation} onChange={(v) => set({ bookingSettings: { ...bs, requireConfirmation: v } })} />
          </section>
        )}
        {hasModule('menu') && (
          <section className="card flex flex-col gap-3 p-5">
            <h2 className="font-display text-base font-bold">Pedidos pelo celular</h2>
            <Checkbox label="Receber pedidos pelo cardápio online" checked={f.menuSettings.ordersEnabled !== false} onChange={(v) => set({ menuSettings: { ...f.menuSettings, ordersEnabled: v } })} />
            <p className="text-sm text-muted">Desligado, o cardápio continua visível, mas sem o botão de pedir.</p>
          </section>
        )}
      </div>
      <div className="sticky bottom-4 mt-6 flex justify-end">
        <AsyncButton
          className="btn-brand shadow-lg"
          disabled={!form}
          onClick={async () => {
            const body = {
              ...form,
              bookingSettings: Object.fromEntries(Object.entries(form.bookingSettings).map(([k, v]) => [k, typeof v === 'boolean' ? v : Number(v)])),
            };
            try {
              await api.put('/admin/settings', body);
              toast.success('Dados da arena salvos');
              setForm(null);
              reload();
              refresh();
            } catch (err) {
              toast.fromError(err);
            }
          }}
        >
          Salvar alterações
        </AsyncButton>
      </div>
    </>
  );
}
