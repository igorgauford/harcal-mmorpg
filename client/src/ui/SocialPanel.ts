import type { PartyUpdateMessage } from "@harcal/shared";
import type { NetworkClient } from "../network/NetworkClient";
import type { SocialClient } from "../network/SocialClient";

/**
 * Painel SOCIAL (Etapa 10) — DOM: amigos (lista com online, pedidos,
 * aceitar/recusar/remover), clã (criar/entrar/sair) e party atual
 * (membros, convidar por nome, aceitar convite, sair).
 * Amigos/clãs usam as rotas HTTP (exigem conta logada); a party usa
 * as mensagens da sala em tempo real.
 */
export class SocialPanel {
  private readonly root: HTMLDivElement;
  private readonly body: HTMLDivElement;
  private party: PartyUpdateMessage | null = null;
  private invitedBy: string | null = null;

  constructor(
    parent: HTMLElement,
    private readonly social: SocialClient,
    private readonly network: NetworkClient,
    private readonly isLoggedIn: () => boolean,
  ) {
    this.root = document.createElement("div");
    this.root.id = "social-panel";
    this.root.className = "game-panel hidden";
    this.root.innerHTML = `
      <div class="panel-header">
        <strong>Social</strong>
        <button class="panel-close" type="button">×</button>
      </div>
      <div class="panel-body"></div>
    `;
    parent.appendChild(this.root);
    this.body = this.root.querySelector(".panel-body") as HTMLDivElement;
    this.root
      .querySelector(".panel-close")
      ?.addEventListener("click", () => this.toggle(false));
  }

  toggle(force?: boolean): void {
    const show = force ?? this.root.classList.contains("hidden");
    this.root.classList.toggle("hidden", !show);
    if (show) void this.refresh();
  }

  get isOpen(): boolean {
    return !this.root.classList.contains("hidden");
  }

  /** Atualiza a party exibida (callback do NetworkClient). */
  setParty(party: PartyUpdateMessage | null): void {
    this.party = party;
    if (this.isOpen) void this.refresh();
  }

  /** Convite de party recebido. */
  setInvite(fromName: string): void {
    this.invitedBy = fromName;
    if (this.isOpen) void this.refresh();
  }

  private async refresh(): Promise<void> {
    const sections: string[] = [];

    // ---- Party (tempo real, via sala) ----
    const partyRows = this.party
      ? this.party.members
          .map(
            (m) =>
              `<div class="social-row"><span>${escapeHtml(m.name)}${m.leader ? " 👑" : ""}</span></div>`,
          )
          .join("")
      : `<div class="social-row"><span>Você não está numa party.</span></div>`;
    sections.push(`
      <h4>Party</h4>
      ${partyRows}
      ${
        this.invitedBy
          ? `<div class="social-row"><span>Convite de ${escapeHtml(this.invitedBy)}</span>
               <button data-act="party-accept" type="button">Aceitar</button></div>`
          : ""
      }
      <div class="social-row">
        <input id="party-name" type="text" placeholder="Nome p/ convidar" />
        <button data-act="party-invite" type="button">Convidar</button>
        ${this.party ? `<button data-act="party-leave" type="button">Sair</button>` : ""}
      </div>
    `);

    if (!this.isLoggedIn()) {
      sections.push(`<p class="social-note">Entre com sua conta para amigos e clãs.</p>`);
      this.body.innerHTML = sections.join("");
      this.wireButtons();
      return;
    }

    // ---- Amigos (HTTP) ----
    try {
      const friends = await this.social.listFriends();
      const rows = friends
        .map((f) => {
          const dot = f.online ? "🟢" : "⚫";
          const actions =
            f.status === "pending" && f.direction === "received"
              ? `<button data-act="friend-accept" data-name="${escapeHtml(f.name)}" type="button">Aceitar</button>
                 <button data-act="friend-remove" data-name="${escapeHtml(f.name)}" type="button">Recusar</button>`
              : f.status === "accepted"
                ? `<button data-act="friend-remove" data-name="${escapeHtml(f.name)}" type="button">Remover</button>`
                : `<span class="social-note">aguardando…</span>`;
          return `<div class="social-row"><span>${dot} ${escapeHtml(f.name)}</span><span>${actions}</span></div>`;
        })
        .join("");
      sections.push(`
        <h4>Amigos</h4>
        ${rows || `<div class="social-row"><span>Nenhum amigo ainda.</span></div>`}
        <div class="social-row">
          <input id="friend-name" type="text" placeholder="Nome do personagem" />
          <button data-act="friend-add" type="button">Adicionar</button>
        </div>
      `);
    } catch (err) {
      sections.push(`<p class="social-note">Amigos indisponíveis: ${escapeHtml(String(err))}</p>`);
    }

    // ---- Clã (HTTP) ----
    try {
      const mine = await this.social.myClan();
      if (mine) {
        sections.push(`
          <h4>Clã</h4>
          <div class="social-row"><span>${escapeHtml(mine.name)} (${escapeHtml(mine.role)})</span>
            <button data-act="clan-leave" type="button">Sair</button></div>
        `);
      } else {
        const clans = await this.social.listClans();
        const rows = clans
          .map(
            (c) =>
              `<div class="social-row"><span>${escapeHtml(c.name)} — ${c.members} membros</span>
                 <button data-act="clan-join" data-name="${escapeHtml(c.name)}" type="button">Entrar</button></div>`,
          )
          .join("");
        sections.push(`
          <h4>Clãs</h4>
          ${rows}
          <div class="social-row">
            <input id="clan-name" type="text" placeholder="Nome do novo clã" />
            <button data-act="clan-create" type="button">Criar</button>
          </div>
        `);
      }
    } catch (err) {
      sections.push(`<p class="social-note">Clãs indisponíveis: ${escapeHtml(String(err))}</p>`);
    }

    this.body.innerHTML = sections.join("");
    this.wireButtons();
  }

  private wireButtons(): void {
    this.body.querySelectorAll<HTMLButtonElement>("button[data-act]").forEach((btn) => {
      btn.addEventListener("click", () => {
        void this.onAction(btn.dataset.act ?? "", btn.dataset.name);
      });
    });
  }

  private async onAction(act: string, name?: string): Promise<void> {
    const inputValue = (id: string): string =>
      (this.body.querySelector<HTMLInputElement>(id)?.value ?? "").trim();
    try {
      switch (act) {
        case "party-invite": {
          const target = inputValue("#party-name");
          if (target) this.network.sendPartyInvite(target);
          break;
        }
        case "party-accept":
          this.network.sendPartyAccept();
          this.invitedBy = null;
          break;
        case "party-leave":
          this.network.sendPartyLeave();
          this.party = null;
          break;
        case "friend-add": {
          const target = inputValue("#friend-name");
          if (target) await this.social.requestFriend(target);
          break;
        }
        case "friend-accept":
          if (name) await this.social.respondFriend(name, true);
          break;
        case "friend-remove":
          if (name) await this.social.removeFriend(name);
          break;
        case "clan-create": {
          const clan = inputValue("#clan-name");
          if (clan) await this.social.createClan(clan);
          break;
        }
        case "clan-join":
          if (name) await this.social.joinClan(name);
          break;
        case "clan-leave":
          await this.social.leaveClan();
          break;
      }
    } catch {
      /* o refresh abaixo mostra o estado real */
    }
    void this.refresh();
  }
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}
