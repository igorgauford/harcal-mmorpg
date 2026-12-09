import type {
  AccountPublic,
  AuthTokens,
  CharacterData,
} from "@harcal/shared";
import { clientConfig } from "../config";
import { logger } from "../logger";

/**
 * Cliente da API HTTP de CONTAS E PERSONAGENS (Etapa 4).
 * Guarda os tokens no localStorage (sessão recuperável: ao abrir o
 * jogo, `restoreSession()` troca o refresh salvo por tokens novos).
 * O access token vai no cabeçalho Authorization das chamadas e no
 * join da sala do Colyseus — segredos de servidor NUNCA ficam aqui
 * (regra 14): só os tokens do próprio usuário.
 */
const STORAGE_KEY = "harcal:refreshToken";

interface ApiError {
  error?: { code?: string; message?: string };
}

export class AuthClient {
  private accessToken: string | null = null;

  get isLoggedIn(): boolean {
    return this.accessToken !== null;
  }

  get token(): string | null {
    return this.accessToken;
  }

  private async request<T>(
    method: string,
    path: string,
    body?: unknown,
    withAuth = false,
  ): Promise<T> {
    const res = await fetch(`${clientConfig.apiUrl}${path}`, {
      method,
      headers: {
        "content-type": "application/json",
        ...(withAuth && this.accessToken
          ? { authorization: `Bearer ${this.accessToken}` }
          : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    if (res.status === 204) return undefined as T;
    const data = (await res.json().catch(() => ({}))) as T & ApiError;
    if (!res.ok) {
      const message = data.error?.message ?? `Erro HTTP ${res.status}`;
      logger.warn("API respondeu erro", { path, status: res.status, message });
      throw new Error(message);
    }
    return data;
  }

  private storeTokens(tokens: AuthTokens): AuthTokens {
    this.accessToken = tokens.accessToken;
    localStorage.setItem(STORAGE_KEY, tokens.refreshToken);
    return tokens;
  }

  async register(email: string, password: string): Promise<AuthTokens> {
    const tokens = await this.request<AuthTokens>("POST", "/auth/register", {
      email,
      password,
    });
    return this.storeTokens(tokens);
  }

  async login(email: string, password: string): Promise<AuthTokens> {
    const tokens = await this.request<AuthTokens>("POST", "/auth/login", {
      email,
      password,
    });
    return this.storeTokens(tokens);
  }

  /** Recuperação de sessão: usa o refresh salvo, sem pedir a senha. */
  async restoreSession(): Promise<AccountPublic | null> {
    const refreshToken = localStorage.getItem(STORAGE_KEY);
    if (!refreshToken) return null;
    try {
      const tokens = await this.request<AuthTokens>("POST", "/auth/refresh", {
        refreshToken,
      });
      this.storeTokens(tokens);
      return tokens.account;
    } catch {
      localStorage.removeItem(STORAGE_KEY);
      this.accessToken = null;
      return null;
    }
  }

  async logout(): Promise<void> {
    const refreshToken = localStorage.getItem(STORAGE_KEY);
    if (refreshToken) {
      await this.request("POST", "/auth/logout", { refreshToken }).catch(() => undefined);
    }
    localStorage.removeItem(STORAGE_KEY);
    this.accessToken = null;
  }

  async me(): Promise<AccountPublic> {
    return this.request<AccountPublic>("GET", "/auth/me", undefined, true);
  }

  async listCharacters(): Promise<CharacterData[]> {
    return this.request<CharacterData[]>("GET", "/characters", undefined, true);
  }

  async createCharacter(name: string, appearance: string): Promise<CharacterData> {
    return this.request<CharacterData>(
      "POST",
      "/characters",
      { name, appearance },
      true,
    );
  }

  async deleteCharacter(id: string, confirmName: string): Promise<void> {
    await this.request(
      "DELETE",
      `/characters/${id}`,
      { confirmName },
      true,
    );
  }
}
