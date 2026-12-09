/**
 * Erros compartilhados: códigos estáveis + classe AppError.
 * O servidor usa AppError no handler global; o cliente usa os códigos
 * para decidir o que mostrar ao jogador.
 */

export enum ErrorCode {
  UNKNOWN = "UNKNOWN",
  VALIDATION_ERROR = "VALIDATION_ERROR",
  UNAUTHORIZED = "UNAUTHORIZED",
  NOT_FOUND = "NOT_FOUND",
  ROOM_NOT_FOUND = "ROOM_NOT_FOUND",
  ROOM_FULL = "ROOM_FULL",
  DB_UNAVAILABLE = "DB_UNAVAILABLE",
}

/**
 * Erro de aplicação com código estável e status HTTP.
 * `isOperational = true` significa erro esperado (ex.: validação);
 * erros não operacionais são tratados como bug/falha interna e, em
 * produção, a mensagem interna nunca é exposta ao cliente.
 */
export class AppError extends Error {
  public readonly code: ErrorCode;
  public readonly statusCode: number;
  public readonly isOperational: boolean;

  constructor(
    message: string,
    code: ErrorCode = ErrorCode.UNKNOWN,
    statusCode = 500,
    isOperational = true,
  ) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.statusCode = statusCode;
    this.isOperational = isOperational;
    Error.captureStackTrace?.(this, this.constructor);
  }
}

/** Formato padrão de erro devolvido pelas rotas HTTP do servidor. */
export interface ApiErrorBody {
  error: {
    code: ErrorCode;
    message: string;
    stack?: string;
  };
}
