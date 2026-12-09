import { randomUUID } from "node:crypto";

/**
 * Serviço de PARTY/GRUPO (Etapa 10) — processo-wide: membros podem
 * estar em mapas diferentes. Convites expiram; a party se desfaz
 * quando o último sai. Só contas (convidados não têm party).
 * As notificações usam callbacks registrados pelas salas.
 */
export interface PartyMember {
  accountId: string;
  name: string;
}

export interface Party {
  id: string;
  leaderAccountId: string;
  members: Map<string, PartyMember>;
}

interface Invite {
  partyId: string;
  fromAccountId: string;
  expiresAt: number;
}

const parties = new Map<string, Party>();
const partyByAccount = new Map<string, string>();
const invites = new Map<string, Invite>(); // chave: accountId convidado

const INVITE_TTL_MS = 60_000;

export type PartyNotifier = (
  accountId: string,
  kind: "update" | "invite",
  payload: unknown,
) => void;

let notifier: PartyNotifier | null = null;

/** Registra o canal de notificação (salas chamam no boot do processo). */
export function setPartyNotifier(fn: PartyNotifier): void {
  notifier = fn;
}

function notifyUpdate(party: Party): void {
  const payload = {
    partyId: party.id,
    leaderAccountId: party.leaderAccountId,
    members: [...party.members.values()].map((m) => ({
      accountId: m.accountId,
      name: m.name,
      leader: m.accountId === party.leaderAccountId,
    })),
  };
  for (const member of party.members.values()) {
    notifier?.(member.accountId, "update", payload);
  }
}

/** Cria uma party com o jogador como líder (ou devolve a atual). */
export function createOrGetParty(accountId: string, name: string): Party {
  const existingId = partyByAccount.get(accountId);
  if (existingId) {
    const existing = parties.get(existingId);
    if (existing) return existing;
  }
  const party: Party = {
    id: randomUUID(),
    leaderAccountId: accountId,
    members: new Map([[accountId, { accountId, name }]]),
  };
  parties.set(party.id, party);
  partyByAccount.set(accountId, party.id);
  return party;
}

/** Convida um jogador (por conta) para a party do convidante. */
export function inviteToParty(
  fromAccountId: string,
  fromName: string,
  toAccountId: string,
): { ok: boolean; reason?: string } {
  if (fromAccountId === toAccountId) return { ok: false, reason: "self" };
  if (partyByAccount.has(toAccountId)) return { ok: false, reason: "already_in_party" };
  const party = createOrGetParty(fromAccountId, fromName);
  invites.set(toAccountId, {
    partyId: party.id,
    fromAccountId,
    expiresAt: Date.now() + INVITE_TTL_MS,
  });
  notifier?.(toAccountId, "invite", {
    partyId: party.id,
    fromName,
    expiresInSeconds: INVITE_TTL_MS / 1000,
  });
  return { ok: true };
}

/** Aceita o convite pendente do jogador. */
export function acceptInvite(
  accountId: string,
  name: string,
): { ok: boolean; reason?: string } {
  const invite = invites.get(accountId);
  if (!invite || invite.expiresAt < Date.now()) {
    invites.delete(accountId);
    return { ok: false, reason: "no_invite" };
  }
  const party = parties.get(invite.partyId);
  if (!party) {
    invites.delete(accountId);
    return { ok: false, reason: "party_gone" };
  }
  invites.delete(accountId);
  party.members.set(accountId, { accountId, name });
  partyByAccount.set(accountId, party.id);
  notifyUpdate(party);
  return { ok: true };
}

/** Sai da party (liderança passa ao próximo membro; vazio = desfaz). */
export function leaveParty(accountId: string): void {
  const partyId = partyByAccount.get(accountId);
  if (!partyId) return;
  partyByAccount.delete(accountId);
  const party = parties.get(partyId);
  if (!party) return;
  party.members.delete(accountId);
  if (party.members.size === 0) {
    parties.delete(partyId);
    return;
  }
  if (party.leaderAccountId === accountId) {
    party.leaderAccountId = [...party.members.keys()][0]!;
  }
  notifyUpdate(party);
}

/** Party atual de um jogador (para testes/diagnóstico). */
export function getPartyOf(accountId: string): Party | undefined {
  const id = partyByAccount.get(accountId);
  return id ? parties.get(id) : undefined;
}
