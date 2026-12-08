// Formatação e rótulos em português

export const money = (cents) =>
  ((cents || 0) / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

export const centsFromInput = (value) => {
  const n = Number(String(value).replace(/\./g, '').replace(',', '.'));
  return Number.isFinite(n) ? Math.round(n * 100) : 0;
};
export const inputFromCents = (cents) => ((cents || 0) / 100).toFixed(2).replace('.', ',');

export function dateBR(value) {
  if (!value) return '';
  const s = typeof value === 'string' ? value : value.toISOString();
  const [y, m, d] = s.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export const dateTimeBR = (value) =>
  value ? new Date(value).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';

export function todayISO() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function addDaysISO(date, n) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

const WEEKDAYS = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
export const WEEKDAYS_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
export const weekdayName = (i) => WEEKDAYS[i];
export function weekdayOfISO(date) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
export function dayLabel(date) {
  const wd = WEEKDAYS_SHORT[weekdayOfISO(date)];
  const [, m, d] = date.split('-');
  return `${wd} ${d}/${m}`;
}

export const SPORTS = {
  BEACH_TENNIS: 'Beach tennis',
  BEACH_VOLLEYBALL: 'Vôlei de areia',
  FOOTVOLLEY: 'Futevôlei',
};

export const MODALITIES = { MALE: 'Masculino', FEMALE: 'Feminino', MIXED: 'Misto', OPEN: 'Livre' };

export const CIRCUIT_STATUS = { PLANNING: 'Planejamento', ACTIVE: 'Ativo', FINISHED: 'Finalizado', ARCHIVED: 'Arquivado' };
export const PERIODS = { QUARTERLY: 'Trimestral', SEMIANNUAL: 'Semestral', ANNUAL: 'Anual', CUSTOM: 'Personalizado' };
export const STAGE_STATUS = {
  PLANNING: 'Planejamento',
  REGISTRATION_OPEN: 'Inscrições abertas',
  REGISTRATION_CLOSED: 'Inscrições encerradas',
  IN_PROGRESS: 'Em andamento',
  FINISHED: 'Finalizada',
};
export const STAGE_FORMATS = { GROUPS: 'Somente grupos', GROUPS_KNOCKOUT: 'Grupos + mata-mata', KNOCKOUT: 'Somente mata-mata' };
export const SC_STATUS = {
  REGISTRATION: 'Inscrições',
  GROUPS_CONFIRMED: 'Grupos gerados',
  KNOCKOUT_CONFIRMED: 'Mata-mata gerado',
  HOMOLOGATED: 'Homologada',
};
export const MATCH_STATUS = {
  SCHEDULED: 'A jogar',
  IN_PROGRESS: 'Em quadra',
  FINISHED: 'Finalizada',
  WALKOVER: 'W.O.',
  CANCELLED: 'Cancelada',
};
export const BOOKING_STATUS = {
  PENDING: 'Aguardando confirmação',
  CONFIRMED: 'Confirmada',
  CANCELLED: 'Cancelada',
  COMPLETED: 'Concluída',
  NO_SHOW: 'Não compareceu',
};
export const ORDER_STATUS = {
  RECEIVED: 'Recebido',
  PREPARING: 'Em preparo',
  READY: 'Pronto',
  DELIVERED: 'Entregue',
  CANCELLED: 'Cancelado',
};
export const PAYMENT_METHODS = { PIX: 'Pix', DINHEIRO: 'Dinheiro', CARTAO_CREDITO: 'Cartão de crédito', CARTAO_DEBITO: 'Cartão de débito', OUTRO: 'Outro' };
export const ROLES = {
  SUPERADMIN: 'Dono da plataforma',
  ADMIN: 'Administrador',
  ORGANIZER: 'Organizador',
  RESULTS_OPERATOR: 'Operador de resultados',
  ATTENDANT: 'Atendimento',
};
export const ARENA_STATUS = { TRIAL: 'Em teste', ACTIVE: 'Ativa', SUSPENDED: 'Suspensa', CANCELLED: 'Cancelada' };
export const TIEBREAKERS = {
  WINS: 'Vitórias',
  POINTS: 'Pontos na classificação',
  LOSSES: 'Menos derrotas',
  SET_DIFF: 'Saldo de sets',
  GAME_DIFF: 'Saldo de games/pontos',
  SETS_WON: 'Sets ganhos',
  GAMES_WON: 'Games/pontos ganhos',
  SET_RATIO: 'Média de sets',
  GAME_RATIO: 'Média de games/pontos',
  HEAD_TO_HEAD: 'Confronto direto',
};

export const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

export const setsText = (result) =>
  !result ? '' : result.walkover ? 'W.O.' : (result.sets || []).map((s) => `${s.a}-${s.b}`).join('  ');

export const scoreUnit = (format) => (format?.unit === 'POINTS' ? 'pontos' : 'games');

// Caixa
export const CASH_IN = { MENSALIDADE: 'Mensalidade', AULA: 'Aula avulsa', DAY_USE: 'Day use', EVENTO: 'Evento / torneio', OUTRA_ENTRADA: 'Outra entrada' };
export const CASH_OUT = { DESPESA: 'Despesa', FORNECEDOR: 'Fornecedor', SALARIO: 'Salário / diária', RETIRADA: 'Retirada do caixa' };
export const CASH_LABEL = { ...CASH_IN, ...CASH_OUT, RESERVA: 'Reserva de quadra', BAR: 'Bar / cardápio' };

// Lista de espera e mural de parceiros
export const WAITLIST_STATUS = { WAITING: 'Aguardando', NOTIFIED: 'Horário liberou', BOOKED: 'Reservou', CANCELLED: 'Saiu da lista', EXPIRED: 'Horário passou' };
export const LEVELS = { INICIANTE: 'Iniciante', INTERMEDIARIO: 'Intermediário', AVANCADO: 'Avançado' };
export const LOOKING_FOR = { DUPLA: 'Parceiro(a) de dupla', ADVERSARIOS: 'Dupla adversária', COMPLETAR: 'Completar o jogo', TREINO: 'Treinar junto' };
export const whatsappUrl = (phone, text) => {
  const digits = String(phone || '').replace(/\D/g, '').replace(/^55/, '');
  return `https://wa.me/55${digits}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
};
export const phoneBR = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length === 11 ? `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}` : d.length === 10 ? `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}` : p;
};
