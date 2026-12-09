/**
 * Contratos de CONTAS E PERSONAGENS (Etapa 4) + validações puras.
 * As validações vivem aqui para cliente e servidor aplicarem as
 * MESMAS regras — mas a palavra final é sempre do servidor.
 */

/** Papel da conta. GM/moderador é papel de CONTA, nunca nome de personagem. */
export type AccountRole = "player" | "moderator" | "admin";

/** Conta como pode ser exposta pela API (NUNCA inclui senha/hash). */
export interface AccountPublic {
  id: string;
  email: string;
  role: AccountRole;
  createdAt: string;
}

/** Atributos base de combate/progressão do personagem. */
export interface CharacterAttributes {
  attack: number;
  defense: number;
  maxHp: number;
}

/** Atributos iniciais de um personagem recém-criado. */
export const DEFAULT_ATTRIBUTES: CharacterAttributes = {
  attack: 5,
  defense: 2,
  maxHp: 30,
};

/** Personagem persistido (forma devolvida pela API). */
export interface CharacterData {
  id: string;
  accountId: string;
  name: string;
  appearance: string;
  level: number;
  xp: number;
  coins: number;
  mapId: string;
  x: number;
  y: number;
  dir: string;
  attributes: CharacterAttributes;
  /** Pontos de evolução disponíveis (Etapa 9). */
  attributePoints: number;
  createdAt: string;
}

/**
 * Aparências disponíveis na criação: os HERÓIS do Pacote 03.
 * O id da aparência É o id do asset no catálogo do cliente.
 */
export interface AppearanceDef {
  id: string;
  label: string;
}

export const APPEARANCE_CATALOG: AppearanceDef[] = [
  { id: "hero_male", label: "Herói" },
  { id: "hero_female", label: "Heroína" },
  { id: "hero_male_v2", label: "Herói (variante vermelha)" },
  { id: "hero_female_v2", label: "Heroína (variante azul)" },
  { id: "hero_male_v3", label: "Herói (variante verde)" },
  { id: "hero_female_v3", label: "Heroína (variante verde)" },
  { id: "hero_knight", label: "Cavaleiro" },
  { id: "hero_mage", label: "Mago" },
  { id: "hero_archer", label: "Arqueiro" },
];

export function isValidAppearance(id: string): boolean {
  return APPEARANCE_CATALOG.some((a) => a.id === id);
}

/** Resposta padrão de autenticação bem-sucedida. */
export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  account: AccountPublic;
}

// ---------------------------------------------------------------------------
// Validações puras (cliente usa para feedback; servidor usa para decidir)
// ---------------------------------------------------------------------------

/** E-mail: formato simples e tamanho razoável. */
export function validateEmail(email: unknown): string | null {
  if (typeof email !== "string") return "E-mail inválido";
  const e = email.trim().toLowerCase();
  if (e.length < 5 || e.length > 120) return "E-mail inválido";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) return "E-mail inválido";
  return null;
}

/** Senha: mínimo de 8 caracteres (a força real vem do hash lento no servidor). */
export function validatePassword(password: unknown): string | null {
  if (typeof password !== "string") return "Senha inválida";
  if (password.length < 8 || password.length > 72) {
    return "A senha deve ter entre 8 e 72 caracteres";
  }
  return null;
}

/** Nomes reservados (não podem ser usados por personagens de jogadores). */
export const RESERVED_NAMES = [
  "gm",
  "game master",
  "admin",
  "administrador",
  "moderador",
  "suporte",
  "sistema",
  "harcal",
  "dono",
  "owner",
  "staff",
] as const;

/**
 * Nome de personagem: 3–16 caracteres; letras (com acentos), números e
 * espaços internos; sem espaços nas pontas; não pode ser reservado.
 */
export function validateCharacterName(name: unknown): string | null {
  if (typeof name !== "string") return "Nome inválido";
  if (name !== name.trim()) return "O nome não pode começar/terminar com espaço";
  if (name.length < 3 || name.length > 16) {
    return "O nome deve ter entre 3 e 16 caracteres";
  }
  if (!/^[A-Za-zÀ-ÖØ-öø-ÿ0-9 ]+$/.test(name)) {
    return "O nome só pode ter letras, números e espaços";
  }
  if (/ {2,}/.test(name)) return "O nome não pode ter espaços duplos";
  const lower = name.toLowerCase();
  if ((RESERVED_NAMES as readonly string[]).includes(lower)) {
    return "Este nome é reservado";
  }
  return null;
}
