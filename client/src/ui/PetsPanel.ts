import type { PetsUpdateMessage } from "@harcal/shared";

/**
 * Painel de PETS (Etapa 8) — DOM, fora do canvas.
 * Lista os pets do jogador (vindos de PETS_UPDATE, mensagem privada)
 * com botões de invocar/guardar. Quem valida posse e aplica
 * passivas é o servidor; aqui só enviamos intenções.
 */
export interface PetsActions {
  summon(petId: string): void;
  dismiss(): void;
}

export class PetsPanel {
  private readonly root: HTMLElement;
  private readonly actions: PetsActions;

  constructor(root: HTMLElement, actions: PetsActions) {
    this.root = root;
    this.actions = actions;
    this.root.style.display = "none";
  }

  update(msg: PetsUpdateMessage): void {
    this.root.innerHTML = "";
    if (msg.pets.length === 0) {
      this.root.style.display = "none";
      return;
    }
    this.root.style.display = "block";
    const title = document.createElement("div");
    title.className = "inv-title";
    title.textContent = "🐾 Pets";
    this.root.appendChild(title);
    for (const pet of msg.pets) {
      const el = document.createElement("button");
      el.className = "inv-item";
      el.textContent = pet.active
        ? `${pet.name} · Nv ${pet.level} (ativo) — guardar`
        : `${pet.name} · Nv ${pet.level} (${pet.rarity}) — invocar`;
      el.addEventListener("click", () => {
        if (pet.active) this.actions.dismiss();
        else this.actions.summon(pet.id);
      });
      this.root.appendChild(el);
    }
  }
}
