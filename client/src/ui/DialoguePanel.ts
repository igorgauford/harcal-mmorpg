import type { DialogueMessage } from "@harcal/shared";

/** Distância (px) a partir da qual o menu de NPC fecha sozinho. */
export const NPC_MENU_CLOSE_DISTANCE_PX = 120;

/** Verdadeiro quando o jogador se afastou o bastante para fechar o menu. */
export function shouldCloseNpcMenu(distancePx: number): boolean {
  return !Number.isFinite(distancePx) || distancePx > NPC_MENU_CLOSE_DISTANCE_PX;
}

export interface DialogueActions {
  openShop(): void;
  openQuests(): void;
  openStorage(): void;
  close(): void;
}

/**
 * Menu de NPC (Etapa 11): mostra o diálogo validado pelo servidor e
 * atalhos para os painéis relacionados. O painel não decide regras:
 * loja, missões e armazém continuam validados no backend a cada ação.
 */
export class DialoguePanel {
  private readonly root: HTMLDivElement;
  private readonly title: HTMLDivElement;
  private readonly lines: HTMLDivElement;
  private readonly shopButton: HTMLButtonElement;
  private npcId: string | null = null;

  constructor(
    parent: HTMLElement,
    private readonly actions: DialogueActions,
  ) {
    this.root = document.createElement("div");
    this.root.id = "dialogue-panel";
    this.root.className = "dialogue-panel";
    this.root.style.display = "none";

    this.title = document.createElement("div");
    this.title.className = "dialogue-title";
    this.lines = document.createElement("div");
    this.lines.className = "dialogue-lines";

    const actionsRow = document.createElement("div");
    actionsRow.className = "dialogue-actions";

    this.shopButton = this.makeButton("Loja", () => {
      this.actions.openShop();
      this.hide();
    });
    const questsButton = this.makeButton("Missões", () => {
      this.actions.openQuests();
      this.hide();
    });
    const storageButton = this.makeButton("Armazém", () => {
      this.actions.openStorage();
      this.hide();
    });
    const closeButton = this.makeButton("Fechar", () => {
      this.actions.close();
      this.hide();
    });
    actionsRow.append(this.shopButton, questsButton, storageButton, closeButton);
    this.root.append(this.title, this.lines, actionsRow);
    parent.appendChild(this.root);
  }

  private makeButton(label: string, onClick: () => void): HTMLButtonElement {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
  }

  show(message: DialogueMessage, hasShop: boolean): void {
    this.npcId = message.npcId;
    this.title.textContent = message.name;
    this.lines.replaceChildren(
      ...message.lines.map((line) => {
        const p = document.createElement("p");
        p.textContent = line;
        return p;
      }),
    );
    this.shopButton.style.display = hasShop ? "" : "none";
    this.root.style.display = "block";
  }

  /** A loja chega logo após o diálogo: revela o atalho quando ela existe. */
  setShopAvailable(available: boolean): void {
    this.shopButton.style.display = available ? "" : "none";
  }

  hide(): void {
    this.root.style.display = "none";
    this.npcId = null;
  }

  get isOpen(): boolean {
    return this.root.style.display !== "none";
  }

  get currentNpcId(): string | null {
    return this.npcId;
  }
}
