import {
  APPEARANCE_CATALOG,
  validateCharacterName,
  type CharacterData,
} from "@harcal/shared";
import type { AuthClient } from "../network/AuthClient";

/** Escolha feita na tela inicial antes de a cena do mundo iniciar. */
export type SessionSelection =
  | { mode: "guest"; playerName?: string }
  | { mode: "character"; character: CharacterData };

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label: string, className = "login-button"): HTMLButtonElement {
  const node = element("button", className, label);
  node.type = "button";
  return node;
}

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : "Algo deu errado. Tente de novo.";
}

/**
 * Tela inicial (Etapa 11): login/cadastro, seleção e criação de
 * personagens e entrada como convidado.
 *
 * A tela só coleta a escolha e chama a API de contas. Senhas nunca
 * são guardadas por este componente; os tokens ficam no AuthClient.
 */
export class LoginScreen {
  private readonly root: HTMLElement;
  private readonly card: HTMLDivElement;
  private resolveSelection: ((selection: SessionSelection) => void) | null = null;
  private finished = false;

  constructor(
    parent: HTMLElement,
    private readonly auth: AuthClient,
  ) {
    this.root = element("section", "login-screen");
    this.root.id = "login-screen";
    this.card = element("div", "login-card");
    this.root.appendChild(this.card);
    parent.appendChild(this.root);
  }

  /** Exibe a tela e resolve quando o jogador escolhe como entrar. */
  start(): Promise<SessionSelection> {
    return new Promise((resolve) => {
      this.resolveSelection = resolve;
      void this.boot();
    });
  }

  private async boot(): Promise<void> {
    this.renderMessage("Carregando sua sessão...");
    try {
      const account = await this.auth.restoreSession();
      if (account) {
        await this.showCharacters();
        return;
      }
    } catch {
      // Sessão inválida/expirada: cai para o formulário de entrada.
    }
    this.showAuth();
  }

  private renderMessage(text: string): void {
    this.card.replaceChildren(element("h1", "login-title", "Harcal Stone Online"), element("p", "login-muted", text));
  }

  private showAuth(error = ""): void {
    let mode: "login" | "register" = "login";
    const title = element("h1", "login-title", "Harcal Stone Online");
    const subtitle = element("p", "login-muted", "Entre com sua conta ou jogue como convidado.");
    const form = element("form", "login-form");
    const email = element("input", "login-input");
    email.type = "email";
    email.autocomplete = "email";
    email.placeholder = "E-mail";
    email.required = true;
    const password = element("input", "login-input");
    password.type = "password";
    password.autocomplete = "current-password";
    password.placeholder = "Senha (8 a 72 caracteres)";
    password.required = true;
    const submit = button("Entrar", "login-button primary");
    submit.type = "submit";
    const switchMode = button("Ainda não tenho conta — criar agora", "login-button link");
    const message = element("p", "login-error", error);
    form.append(email, password, submit, switchMode, message);
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void (async () => {
        submit.disabled = true;
        message.textContent = "";
        try {
          if (mode === "login") await this.auth.login(email.value.trim(), password.value);
          else await this.auth.register(email.value.trim(), password.value);
          await this.showCharacters();
        } catch (err) {
          message.textContent = errorMessage(err);
          submit.disabled = false;
        }
      })();
    });
    switchMode.addEventListener("click", () => {
      mode = mode === "login" ? "register" : "login";
      submit.textContent = mode === "login" ? "Entrar" : "Criar conta";
      password.autocomplete = mode === "login" ? "current-password" : "new-password";
      switchMode.textContent =
        mode === "login" ? "Ainda não tenho conta — criar agora" : "Já tenho conta — entrar";
      message.textContent = "";
    });

    const divider = element("div", "login-divider", "ou");
    const guestLabel = element("label", "login-label", "Nome do convidado (opcional)");
    const guestName = element("input", "login-input");
    guestName.maxLength = 20;
    guestName.placeholder = "Deixe vazio para gerar um nome";
    const guestButton = button("Jogar como convidado", "login-button");
    guestButton.addEventListener("click", () => {
      const name = guestName.value.trim();
      if (name && (name.length < 2 || name.length > 20)) {
        message.textContent = "O nome do convidado deve ter entre 2 e 20 caracteres.";
        return;
      }
      this.finish({ mode: "guest", playerName: name || undefined });
    });

    this.card.replaceChildren(title, subtitle, form, divider, guestLabel, guestName, guestButton);
    email.focus();
  }

  private async showCharacters(error = ""): Promise<void> {
    this.renderMessage("Carregando personagens...");
    let characters: CharacterData[];
    try {
      characters = await this.auth.listCharacters();
    } catch (err) {
      this.showAuth(errorMessage(err));
      return;
    }

    const title = element("h1", "login-title", "Seus personagens");
    const subtitle = element(
      "p",
      "login-muted",
      characters.length
        ? "Escolha um personagem para entrar no mundo."
        : "Você ainda não tem personagens. Crie o primeiro abaixo.",
    );
    const message = element("p", "login-error", error);
    const list = element("div", "character-list");

    for (const character of characters) {
      const card = element("article", "character-card");
      const appearance =
        APPEARANCE_CATALOG.find((item) => item.id === character.appearance)?.label ??
        character.appearance;
      const name = element("h2", "character-name", character.name);
      const details = element(
        "p",
        "login-muted",
        `Nível ${character.level} · ${appearance} · Mapa: ${character.mapId}`,
      );
      const actions = element("div", "character-actions");
      const play = button("Jogar", "login-button primary");
      play.addEventListener("click", () => {
        this.finish({ mode: "character", character });
      });
      const remove = button("Excluir", "login-button danger");
      remove.addEventListener("click", () => {
        void (async () => {
          const typed = window.prompt(
            `Para excluir ${character.name}, digite o nome exato do personagem:`,
          );
          if (typed !== character.name) {
            if (typed !== null) await this.showCharacters("Exclusão cancelada: o nome não confere.");
            return;
          }
          try {
            await this.auth.deleteCharacter(character.id, typed);
            await this.showCharacters();
          } catch (err) {
            await this.showCharacters(errorMessage(err));
          }
        })();
      });
      actions.append(play, remove);
      card.append(name, details, actions);
      list.appendChild(card);
    }

    const createTitle = element("h2", "login-section-title", "Criar personagem");
    const createForm = element("form", "login-form");
    const nameInput = element("input", "login-input");
    nameInput.placeholder = "Nome do personagem (3 a 16 caracteres)";
    nameInput.required = true;
    const appearanceSelect = element("select", "login-input");
    for (const appearance of APPEARANCE_CATALOG) {
      const option = document.createElement("option");
      option.value = appearance.id;
      option.textContent = appearance.label;
      appearanceSelect.appendChild(option);
    }
    const createButton = button("Criar personagem", "login-button primary");
    createButton.type = "submit";
    const createError = element("p", "login-error");
    createForm.append(nameInput, appearanceSelect, createButton, createError);
    createForm.addEventListener("submit", (event) => {
      event.preventDefault();
      void (async () => {
        const validation = validateCharacterName(nameInput.value);
        if (validation) {
          createError.textContent = validation;
          return;
        }
        createButton.disabled = true;
        try {
          const created = await this.auth.createCharacter(
            nameInput.value,
            appearanceSelect.value,
          );
          this.finish({ mode: "character", character: created });
        } catch (err) {
          createError.textContent = errorMessage(err);
          createButton.disabled = false;
        }
      })();
    });

    const logout = button("Sair da conta", "login-button link");
    logout.addEventListener("click", () => {
      void (async () => {
        await this.auth.logout().catch(() => undefined);
        this.showAuth();
      })();
    });

    this.card.replaceChildren(
      title,
      subtitle,
      message,
      list,
      createTitle,
      createForm,
      logout,
    );
  }

  private finish(selection: SessionSelection): void {
    if (this.finished) return;
    this.finished = true;
    this.root.remove();
    this.resolveSelection?.(selection);
  }
}
