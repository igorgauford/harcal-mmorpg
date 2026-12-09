import type { InventoryEntryState, InventoryUpdateMessage } from "@harcal/shared";
import { logger } from "../logger";

/**
 * Painel de INVENTÁRIO (Etapa 7) — DOM, fora do canvas.
 * Exibe mochila e equipamentos a partir das atualizações do servidor
 * (INVENTORY_UPDATE). Cliques apenas ENVIAM intenções (equipar,
 * desequipar, usar): quem valida e decide é o servidor.
 * Cada item mostra o ÍCONE REAL do Pacote 05 (via resolvedor
 * injetado pela cena); o glifo por categoria é só o fallback dos
 * itens legados que não têm ícone no catálogo.
 */
export interface InventoryActions {
  equip(rowId: string): void;
  unequip(slot: string): void;
  useItem(rowId: string): void;
}

const SLOT_LABELS: Record<string, string> = {
  weapon: "Arma",
  armor: "Armadura",
  helmet: "Capacete",
  shield: "Escudo",
  boots: "Botas",
  cape: "Capa",
  necklace: "Colar",
  ring: "Anel",
  brinco: "Brinco",
  pulseira: "Pulseira",
};

const CATEGORY_ICONS: Record<string, string> = {
  weapon: "🗡️",
  armor: "🛡️",
  shield: "🛡️",
  helmet: "⛑️",
  boots: "🥾",
  cape: "🧣",
  necklace: "📿",
  ring: "💍",
  brinco: "💠",
  pulseira: "⭕",
  potion: "🧪",
  material: "🧫",
  rare: "💎",
  pet: "🥚",
};

/**
 * Resolve a URL do ÍCONE REAL de um item (Pacote 05) a partir do
 * estado do inventário. Quem injeta é a cena (que tem o AssetManager
 * com o `catalogo-itens.json` carregado): para os itens do pacote, o
 * `itemId` É o id do ícone no catálogo. Devolver `undefined` mantém
 * o glifo por categoria como fallback (itens legados sem ícone).
 */
export type InventoryIconResolver = (item: InventoryEntryState) => string | undefined;

export class InventoryPanel {
  private readonly root: HTMLElement;
  private readonly actions: InventoryActions;
  private readonly iconUrlFor?: InventoryIconResolver;
  private visible = false;

  constructor(root: HTMLElement, actions: InventoryActions, iconUrlFor?: InventoryIconResolver) {
    this.root = root;
    this.actions = actions;
    this.iconUrlFor = iconUrlFor;
    this.root.style.display = "none";
  }

  toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? "block" : "none";
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Re-renderiza o painel com o inventário mais recente do servidor. */
  update(msg: InventoryUpdateMessage): void {
    const equipped = msg.items.filter((i) => i.equippedSlot !== null);
    const backpack = msg.items.filter((i) => i.equippedSlot === null);
    this.root.innerHTML = "";

    const title = document.createElement("div");
    title.className = "inv-title";
    title.textContent = `🎒 Inventário (${backpack.length}/${msg.capacity}) — tecla I fecha`;
    this.root.appendChild(title);

    const eqTitle = document.createElement("div");
    eqTitle.className = "inv-section";
    eqTitle.textContent = "Equipado";
    this.root.appendChild(eqTitle);
    if (equipped.length === 0) {
      this.root.appendChild(this.emptyLine("Nada equipado."));
    }
    for (const item of equipped) {
      this.root.appendChild(this.entryEl(item, true));
    }

    const bpTitle = document.createElement("div");
    bpTitle.className = "inv-section";
    bpTitle.textContent = "Mochila";
    this.root.appendChild(bpTitle);
    if (backpack.length === 0) {
      this.root.appendChild(this.emptyLine("Mochila vazia. Derrote monstros e pegue os itens com G."));
    }
    for (const item of backpack) {
      this.root.appendChild(this.entryEl(item, false));
    }
    logger.debug("Painel de inventário atualizado", { itens: msg.items.length });
  }

  private emptyLine(text: string): HTMLElement {
    const el = document.createElement("div");
    el.className = "inv-empty";
    el.textContent = text;
    return el;
  }

  private entryEl(item: InventoryEntryState, isEquipped: boolean): HTMLElement {
    const el = document.createElement("button");
    el.className = "inv-item";
    const slot = item.equippedSlot ? ` [${SLOT_LABELS[item.equippedSlot] ?? item.equippedSlot}]` : "";
    const qty = item.qty > 1 ? ` ×${item.qty}` : "";
    const heal = item.heal ? ` (cura ${item.heal})` : "";
    const label = `${item.name}${qty}${slot}${heal}`;
    // Ícone REAL do item (campo icon do catálogo do Pacote 05)
    // quando o resolvedor encontra a arte; senão, o glifo da
    // categoria continua como fallback.
    const iconUrl = this.iconUrlFor?.(item);
    if (iconUrl) {
      const img = document.createElement("img");
      img.className = "inv-icon";
      img.src = iconUrl;
      img.alt = "";
      img.width = 32;
      img.height = 32;
      el.appendChild(img);
      const span = document.createElement("span");
      span.textContent = label;
      el.appendChild(span);
    } else {
      const icon = CATEGORY_ICONS[item.category] ?? "📦";
      el.textContent = `${icon} ${label}`;
    }
    el.title = isEquipped
      ? "Clique para desequipar"
      : item.heal
        ? "Clique para usar"
        : "Clique para equipar (se for equipamento)";
    el.addEventListener("click", () => {
      if (isEquipped && item.equippedSlot) this.actions.unequip(item.equippedSlot);
      else if (item.heal) this.actions.useItem(item.rowId);
      else this.actions.equip(item.rowId);
    });
    return el;
  }
}
