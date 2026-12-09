/**
 * Configurações do cliente (Etapa 11).
 *
 * O zoom só pode ser alterado por esta tela/configuração: gestos,
 * roda do mouse e atalhos não alteram o zoom. As preferências são
 * apenas de apresentação local e ficam no navegador do jogador.
 */
export interface SettingsStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface GameSettings {
  /** Zoom da câmera: 0,6x a 2,5x, em passos de 0,05. */
  zoom: number;
  /** Mostra nomes sobre personagens, NPCs, monstros e pets. */
  showNames: boolean;
  /** Mostra o painel de chat. */
  showChat: boolean;
  /** Mostra o minimapa. */
  showMinimap: boolean;
}

export const SETTINGS_STORAGE_KEY = "harcal:settings";
export const MIN_ZOOM = 0.6;
export const MAX_ZOOM = 2.5;

export const DEFAULT_SETTINGS: Readonly<GameSettings> = Object.freeze({
  zoom: 1,
  showNames: true,
  showChat: true,
  showMinimap: true,
});

/** Normaliza qualquer valor de zoom para a faixa permitida. */
export function clampZoom(value: unknown): number {
  const numeric = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_SETTINGS.zoom;
  const clamped = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, numeric));
  return Math.round(clamped * 20) / 20;
}

/** Converte dados desconhecidos (JSON/localStorage) em configurações seguras. */
export function normalizeSettings(value: unknown): GameSettings {
  if (!value || typeof value !== "object") return { ...DEFAULT_SETTINGS };
  const raw = value as Partial<Record<keyof GameSettings, unknown>>;
  return {
    zoom: clampZoom(raw.zoom),
    showNames: typeof raw.showNames === "boolean" ? raw.showNames : DEFAULT_SETTINGS.showNames,
    showChat: typeof raw.showChat === "boolean" ? raw.showChat : DEFAULT_SETTINGS.showChat,
    showMinimap:
      typeof raw.showMinimap === "boolean" ? raw.showMinimap : DEFAULT_SETTINGS.showMinimap,
  };
}

function browserStorage(): SettingsStorage | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Carrega as configurações; em caso de erro, devolve os padrões. */
export function loadSettings(storage: SettingsStorage | null = browserStorage()): GameSettings {
  if (!storage) return { ...DEFAULT_SETTINGS };
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    return raw ? normalizeSettings(JSON.parse(raw) as unknown) : { ...DEFAULT_SETTINGS };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

/** Salva uma cópia normalizada e devolve o valor efetivamente salvo. */
export function saveSettings(
  settings: GameSettings,
  storage: SettingsStorage | null = browserStorage(),
): GameSettings {
  const normalized = normalizeSettings(settings);
  if (!storage) return normalized;
  try {
    storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // Navegadores podem bloquear armazenamento; a sessão continua com o valor em memória.
  }
  return normalized;
}
