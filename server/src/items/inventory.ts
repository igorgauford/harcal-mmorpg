import { randomUUID } from "node:crypto";
import type { ItemDef, EquipSlot } from "./catalog";
import { getItemDef } from "./catalog";

/**
 * Lógica PURA de inventário (Etapa 7): opera sobre a lista de pilhas
 * do personagem, sem tocar em banco nem em rede — a sala e o serviço
 * de persistência usam estas funções e o resultado é testável
 * isoladamente. TODA regra (empilhar, capacidade, equipar) vive aqui
 * e roda no servidor; o cliente só exibe.
 */

/** Capacidade da mochila: número máximo de pilhas NÃO equipadas. */
export const BACKPACK_CAPACITY = 24;

export interface InvStack {
  rowId: string;
  itemId: string;
  qty: number;
  /** Slot onde está equipado; null = mochila. */
  equippedSlot: EquipSlot | null;
}

/** Pilhas que ocupam espaço na mochila (não equipadas). */
export function backpackStacks(stacks: InvStack[]): InvStack[] {
  return stacks.filter((s) => s.equippedSlot === null);
}

export function backpackFull(stacks: InvStack[]): boolean {
  return backpackStacks(stacks).length >= BACKPACK_CAPACITY;
}

/**
 * Adiciona `qty` de um item respeitando empilhamento e capacidade.
 * Devolve quanto foi efetivamente adicionado (pode ser parcial se a
 * mochila encher). Não muta a entrada: devolve a nova lista.
 */
export function addToInventory(
  stacks: InvStack[],
  def: ItemDef,
  qty: number,
  capacity: number = BACKPACK_CAPACITY,
): { stacks: InvStack[]; added: number } {
  let remaining = qty;
  const next = stacks.map((s) => ({ ...s }));

  if (def.stackable) {
    // Primeiro completa pilhas existentes do mesmo item.
    for (const stack of next) {
      if (remaining <= 0) break;
      if (stack.itemId === def.id && stack.equippedSlot === null && stack.qty < def.maxStack) {
        const put = Math.min(def.maxStack - stack.qty, remaining);
        stack.qty += put;
        remaining -= put;
      }
    }
  }
  // Depois abre pilhas novas enquanto houver espaço.
  while (remaining > 0) {
    if (backpackStacks(next).length >= capacity) break;
    const put = def.stackable ? Math.min(def.maxStack, remaining) : 1;
    next.push({ rowId: randomUUID(), itemId: def.id, qty: put, equippedSlot: null });
    remaining -= put;
  }
  return { stacks: next, added: qty - remaining };
}

/** Remove `qty` de uma pilha (por rowId). Devolve null se inválido. */
export function removeFromStack(
  stacks: InvStack[],
  rowId: string,
  qty: number,
): InvStack[] | null {
  const idx = stacks.findIndex((s) => s.rowId === rowId);
  if (idx < 0) return null;
  const stack = stacks[idx]!;
  if (qty <= 0 || qty > stack.qty) return null;
  const next = stacks.map((s) => ({ ...s }));
  if (qty === stack.qty) next.splice(idx, 1);
  else next[idx]!.qty -= qty;
  return next;
}

/**
 * Equipa uma pilha: exige item equipável; o que estava no slot volta
 * para a mochila (troca). Devolve null se a operação for inválida.
 */
export function equipStack(stacks: InvStack[], rowId: string): InvStack[] | null {
  const stack = stacks.find((s) => s.rowId === rowId);
  if (!stack || stack.equippedSlot !== null) return null;
  const def = getItemDef(stack.itemId);
  if (!def?.slot) return null;
  const next = stacks.map((s) => ({ ...s }));
  for (const s of next) {
    if (s.equippedSlot === def.slot) s.equippedSlot = null; // troca: antigo volta
  }
  const target = next.find((s) => s.rowId === rowId)!;
  target.equippedSlot = def.slot;
  return next;
}

/**
 * Desequipa o item de um slot para a mochila. Falha se a mochila
 * estiver cheia. Devolve null se não houver item no slot.
 */
export function unequipSlot(stacks: InvStack[], slot: EquipSlot): InvStack[] | null {
  const stack = stacks.find((s) => s.equippedSlot === slot);
  if (!stack) return null;
  if (backpackFull(stacks)) return null;
  const next = stacks.map((s) => ({ ...s }));
  next.find((s) => s.equippedSlot === slot)!.equippedSlot = null;
  return next;
}

/** Soma os bônus de todos os itens equipados. */
export function equipmentBonuses(stacks: InvStack[]): {
  attack: number;
  defense: number;
  maxHp: number;
} {
  const total = { attack: 0, defense: 0, maxHp: 0 };
  for (const stack of stacks) {
    if (stack.equippedSlot === null) continue;
    const bonuses = getItemDef(stack.itemId)?.bonuses;
    if (!bonuses) continue;
    total.attack += bonuses.attack ?? 0;
    total.defense += bonuses.defense ?? 0;
    total.maxHp += bonuses.maxHp ?? 0;
  }
  return total;
}

/** Quantidade total de um item (mochila + equipado). */
export function countItem(stacks: InvStack[], itemId: string): number {
  return stacks
    .filter((s) => s.itemId === itemId)
    .reduce((sum, s) => sum + s.qty, 0);
}
