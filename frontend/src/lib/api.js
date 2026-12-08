// Cliente da API. Descobre a arena (subdomínio ou ?arena=) e envia o token certo.
import axios from 'axios';

const PLATFORM_DOMAIN = (import.meta.env.VITE_PLATFORM_DOMAIN || '').toLowerCase();
const RESERVED = ['www', 'api', 'admin', 'painel', 'master', 'app'];

export function detectArenaSlug() {
  const host = window.location.hostname.toLowerCase();
  if (PLATFORM_DOMAIN && host.endsWith(`.${PLATFORM_DOMAIN}`)) {
    const sub = host.slice(0, -(PLATFORM_DOMAIN.length + 1));
    if (sub && !sub.includes('.') && !RESERVED.includes(sub)) return sub;
    return null;
  }
  // desenvolvimento (ou domínio próprio resolvido pela API): ?arena=slug fica salvo
  const params = new URLSearchParams(window.location.search);
  const fromUrl = params.get('arena');
  if (fromUrl) {
    localStorage.setItem('arenaSlug', fromUrl.toLowerCase());
    return fromUrl.toLowerCase();
  }
  // sem subdomínio (ex.: endereço de testes *.vercel.app): arena padrão definida no build
  return localStorage.getItem('arenaSlug') || (import.meta.env.VITE_DEFAULT_ARENA || '').toLowerCase() || null;
}

export const isPlatformHost = () => {
  const host = window.location.hostname.toLowerCase();
  return Boolean(PLATFORM_DOMAIN) && (host === PLATFORM_DOMAIN || host === `www.${PLATFORM_DOMAIN}` || host === `master.${PLATFORM_DOMAIN}`);
};

export const arenaSlug = detectArenaSlug();

export const tokens = {
  get arena() {
    return localStorage.getItem(`token:${arenaSlug || '-'}`);
  },
  set arena(value) {
    if (value) localStorage.setItem(`token:${arenaSlug || '-'}`, value);
    else localStorage.removeItem(`token:${arenaSlug || '-'}`);
  },
  get platform() {
    return localStorage.getItem('token:platform');
  },
  set platform(value) {
    if (value) localStorage.setItem('token:platform', value);
    else localStorage.removeItem('token:platform');
  },
};

function create(kind) {
  const instance = axios.create({ baseURL: `${import.meta.env.VITE_API_URL || ''}/api` });
  instance.interceptors.request.use((config) => {
    if (kind !== 'platform' && arenaSlug) config.headers['X-Arena'] = arenaSlug;
    const token = kind === 'platform' ? tokens.platform : kind === 'arena' ? tokens.arena : null;
    if (token) config.headers.Authorization = `Bearer ${token}`;
    return config;
  });
  instance.interceptors.response.use(
    (r) => r,
    (err) => {
      if (err.response?.status === 401 && kind !== 'public') {
        if (kind === 'platform') tokens.platform = null;
        else tokens.arena = null;
        window.dispatchEvent(new CustomEvent('auth:expired', { detail: kind }));
      }
      return Promise.reject(err);
    }
  );
  return instance;
}

export const api = create('arena'); // painel da arena
export const publicApi = create('public'); // portal
export const platformApi = create('platform'); // painel master

/** Mensagem de erro amigável vinda da API */
export function errorMessage(err, fallback = 'Não foi possível concluir. Tente novamente.') {
  const data = err?.response?.data;
  if (data?.error?.message) return data.error.message;
  if (err?.message === 'Network Error') return 'Sem conexão com o servidor.';
  return fallback;
}

/** Baixa um arquivo (ex.: Excel) usando o token da sessão */
export async function download(url, filename) {
  const res = await api.get(url, { responseType: 'blob' });
  const href = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = href;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(href);
}

export const assetUrl = (url) => (!url ? null : url.startsWith('http') ? url : `${import.meta.env.VITE_API_URL || ''}${url}`);
