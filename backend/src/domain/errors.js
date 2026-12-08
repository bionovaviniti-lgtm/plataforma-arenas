// Erro de regra de negócio, com mensagem pronta para mostrar ao usuário.
export class DomainError extends Error {
  constructor(message, { code = 'DOMAIN_ERROR', status = 422, details } = {}) {
    super(message);
    this.name = 'DomainError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}
