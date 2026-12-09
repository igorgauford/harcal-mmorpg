import type {
  InventoryEntryState,
  QuestsUpdateMessage,
  ShopUpdateMessage,
  StorageUpdateMessage,
} from "@harcal/shared";

/**
 * Painéis de ECONOMIA (Etapa 9) — DOM, fora do canvas:
 * loja de NPC, armazém e missões. Todos apenas exibem o que o
 * servidor manda e enviam intenções; preços, saldo, distância e
 * recompensas são decididos no servidor.
 */

function el(tag: string, className: string, text: string): HTMLElement {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(className: string, text: string, onClick: () => void): HTMLButtonElement {
  const node = document.createElement("button");
  node.className = className;
  node.textContent = text;
  node.addEventListener("click", onClick);
  return node;
}

// ---------------------------------------------------------------------------
export interface ShopActions {
  buy(npcId: string, itemId: string): void;
  sell(npcId: string, rowId: string): void;
  close(): void;
}

export class ShopPanel {
  private readonly root: HTMLElement;
  private readonly actions: ShopActions;
  private npcId = "";
  private sellRatio = 0.5;
  private backpack: InventoryEntryState[] = [];

  constructor(root: HTMLElement, actions: ShopActions) {
    this.root = root;
    this.actions = actions;
    this.root.style.display = "none";
  }

  /** A mochila mais recente (para a seção de venda). */
  setBackpack(items: InventoryEntryState[]): void {
    this.backpack = items.filter((i) => i.equippedSlot === null);
    if (this.root.style.display !== "none") this.render();
  }

  show(msg: ShopUpdateMessage): void {
    this.npcId = msg.npcId;
    this.sellRatio = msg.sellRatio;
    this.root.dataset.shopName = msg.name;
    this.root.dataset.items = JSON.stringify(msg.items);
    this.root.style.display = "block";
    this.render();
  }

  hide(): void {
    this.root.style.display = "none";
  }

  /** Reabre a última loja recebida (menu de NPC — Etapa 11). */
  open(): void {
    if (!this.npcId) return;
    this.root.style.display = "block";
    this.render();
  }

  private render(): void {
    const items = JSON.parse(this.root.dataset.items ?? "[]") as ShopUpdateMessage["items"];
    this.root.innerHTML = "";
    this.root.appendChild(el("div", "inv-title", `🏪 ${this.root.dataset.shopName ?? "Loja"}`));
    this.root.appendChild(el("div", "inv-section", "Comprar"));
    for (const item of items) {
      this.root.appendChild(
        button("inv-item", `${item.name} — ${item.price} moedas`, () =>
          this.actions.buy(this.npcId, item.itemId),
        ),
      );
    }
    this.root.appendChild(el("div", "inv-section", "Vender (da mochila)"));
    if (this.backpack.length === 0) {
      this.root.appendChild(el("div", "inv-empty", "Nada para vender."));
    }
    for (const item of this.backpack) {
      this.root.appendChild(
        button("inv-item", `${item.name} ×${item.qty}`, () =>
          this.actions.sell(this.npcId, item.rowId),
        ),
      );
    }
    this.root.appendChild(
      button("inv-item", "Fechar loja", () => this.actions.close()),
    );
  }
}

// ---------------------------------------------------------------------------
export interface StorageActions {
  deposit(rowId: string, qty: number): void;
  withdraw(rowId: string, qty: number): void;
}

export class StoragePanel {
  private readonly root: HTMLElement;
  private readonly actions: StorageActions;
  private storage: InventoryEntryState[] = [];
  private backpack: InventoryEntryState[] = [];
  private visible = false;

  constructor(root: HTMLElement, actions: StorageActions) {
    this.root = root;
    this.actions = actions;
    this.root.style.display = "none";
  }

  toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? "block" : "none";
    if (this.visible) this.render();
  }

  /** Abre o armazém (menu de NPC — Etapa 11). */
  open(): void {
    this.visible = true;
    this.root.style.display = "block";
    this.render();
  }

  setStorage(msg: StorageUpdateMessage): void {
    this.storage = msg.items;
    if (this.visible) this.render();
  }

  setBackpack(items: InventoryEntryState[]): void {
    this.backpack = items.filter((i) => i.equippedSlot === null);
    if (this.visible) this.render();
  }

  private render(): void {
    this.root.innerHTML = "";
    this.root.appendChild(el("div", "inv-title", "🏦 Armazém (perto de um NPC) — tecla B fecha"));
    this.root.appendChild(el("div", "inv-section", "Depositado"));
    if (this.storage.length === 0) {
      this.root.appendChild(el("div", "inv-empty", "Armazém vazio."));
    }
    for (const item of this.storage) {
      this.root.appendChild(
        button("inv-item", `${item.name} ×${item.qty} — retirar`, () =>
          this.actions.withdraw(item.rowId, item.qty),
        ),
      );
    }
    this.root.appendChild(el("div", "inv-section", "Mochila (depositar)"));
    for (const item of this.backpack) {
      this.root.appendChild(
        button("inv-item", `${item.name} ×${item.qty} — depositar`, () =>
          this.actions.deposit(item.rowId, item.qty),
        ),
      );
    }
  }
}

// ---------------------------------------------------------------------------
export interface QuestsActions {
  accept(questId: string): void;
  turnin(questId: string): void;
}

export class QuestsPanel {
  private readonly root: HTMLElement;
  private readonly actions: QuestsActions;
  private visible = false;

  constructor(root: HTMLElement, actions: QuestsActions) {
    this.root = root;
    this.actions = actions;
    this.root.style.display = "none";
  }

  toggle(): void {
    this.visible = !this.visible;
    this.root.style.display = this.visible ? "block" : "none";
  }

  /** Abre a lista de missões (menu de NPC — Etapa 11). */
  open(): void {
    this.visible = true;
    this.root.style.display = "block";
  }

  update(msg: QuestsUpdateMessage): void {
    this.root.innerHTML = "";
    this.root.appendChild(el("div", "inv-title", "📜 Missões — tecla M fecha"));
    for (const quest of msg.quests) {
      const status =
        quest.status === "available"
          ? "disponível no NPC"
          : quest.status === "active"
            ? `em andamento: ${quest.progress}/${quest.count}`
            : quest.status === "completed"
              ? "pronta para entregar!"
              : "concluída ✓";
      const row = el("div", "inv-empty", `${quest.name} — ${status}`);
      row.style.marginBottom = "2px";
      this.root.appendChild(row);
      if (quest.status === "available") {
        this.root.appendChild(
          button("inv-item", `Aceitar: ${quest.name}`, () => this.actions.accept(quest.questId)),
        );
      }
      if (quest.status === "completed") {
        this.root.appendChild(
          button("inv-item", `Entregar: ${quest.name}`, () => this.actions.turnin(quest.questId)),
        );
      }
    }
  }
}
