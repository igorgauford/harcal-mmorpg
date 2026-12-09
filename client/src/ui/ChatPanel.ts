import type { ChatMessage } from "@harcal/shared";
import type { NetworkClient } from "../network/NetworkClient";

/**
 * Painel de CHAT (Etapa 10) — DOM sobre o canvas: histórico recente
 * (máx. 50 linhas) e campo de texto. Enter abre/envia; Esc fecha.
 * Comandos no texto:
 * - `/g texto`        -> canal global
 * - `/w Nome texto`   -> privado para o personagem
 * - sem comando       -> canal local (mapa atual)
 * Comandos de moderação (/kick, /anunciar) vão crus ao servidor,
 * que decide pela ROLE da conta.
 */
const MAX_LINES = 50;

export class ChatPanel {
  private readonly root: HTMLDivElement;
  private readonly log: HTMLDivElement;
  private readonly input: HTMLInputElement;
  private lines = 0;

  constructor(
    parent: HTMLElement,
    private readonly network: NetworkClient,
  ) {
    this.root = document.createElement("div");
    this.root.id = "chat-panel";
    this.root.innerHTML = `
      <div class="chat-log"></div>
      <input class="chat-input" type="text" maxlength="200"
             placeholder="Enter para conversar (/g global, /w nome privado)" />
    `;
    parent.appendChild(this.root);
    this.log = this.root.querySelector(".chat-log") as HTMLDivElement;
    this.input = this.root.querySelector(".chat-input") as HTMLInputElement;

    this.input.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key === "Enter") {
        this.submit();
      } else if (event.key === "Escape") {
        this.input.blur();
      }
    });
    // Teclas do jogo não disparam enquanto digita.
    this.input.addEventListener("keyup", (event) => event.stopPropagation());
  }

  /** Mostra/oculta o chat (Configurações — Etapa 11). */
  setVisible(visible: boolean): void {
    this.root.style.display = visible ? "flex" : "none";
  }

  /** Enter fora do campo foca o chat (a cena chama isto). */
  focus(): void {
    this.input.focus();
  }

  get isTyping(): boolean {
    return document.activeElement === this.input;
  }

  /** Exibe uma mensagem recebida do servidor. */
  addMessage(msg: ChatMessage): void {
    const line = document.createElement("div");
    line.className = `chat-line chat-${msg.channel}`;
    const label =
      msg.channel === "global"
        ? "[Global] "
        : msg.channel === "private"
          ? "[Privado] "
          : msg.channel === "system"
            ? ""
            : "";
    line.textContent = `${label}${msg.from}: ${msg.text}`;
    this.log.appendChild(line);
    this.lines += 1;
    while (this.lines > MAX_LINES) {
      this.log.firstElementChild?.remove();
      this.lines -= 1;
    }
    this.log.scrollTop = this.log.scrollHeight;
  }

  private submit(): void {
    const text = this.input.value.trim();
    this.input.value = "";
    this.input.blur();
    if (!text) return;
    if (text.startsWith("/g ")) {
      this.network.sendChat("global", text.slice(3));
      return;
    }
    if (text.startsWith("/w ")) {
      const rest = text.slice(3);
      const space = rest.indexOf(" ");
      if (space > 0) {
        this.network.sendChat("private", rest.slice(space + 1), rest.slice(0, space));
        return;
      }
    }
    if (text.startsWith("/kick") || text.startsWith("/anunciar")) {
      // Comando de moderação: vai como texto; o servidor decide.
      this.network.sendChat("local", text);
      return;
    }
    this.network.sendChat("local", text);
  }
}
