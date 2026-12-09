import {
  MAX_ZOOM,
  MIN_ZOOM,
  clampZoom,
  type GameSettings,
} from "../systems/Settings";

/**
 * Painel de CONFIGURAÇÕES (Etapa 11).
 *
 * Este é o ÚNICO lugar da interface que altera o zoom. Nenhum gesto,
 * roda do mouse, pinça ou atalho muda o zoom fora daqui.
 */
export class SettingsPanel {
  private readonly root: HTMLDivElement;
  private readonly zoomInput: HTMLInputElement;
  private readonly zoomOutput: HTMLOutputElement;
  private readonly namesInput: HTMLInputElement;
  private readonly chatInput: HTMLInputElement;
  private readonly minimapInput: HTMLInputElement;
  private settings: GameSettings;

  constructor(
    parent: HTMLElement,
    initial: GameSettings,
    private readonly onChange: (settings: GameSettings) => void,
  ) {
    this.settings = { ...initial };
    this.root = document.createElement("div");
    this.root.id = "settings-panel";
    this.root.className = "settings-panel";
    this.root.style.display = "none";
    this.root.innerHTML = `
      <div class="panel-header">
        <strong>Configurações</strong>
        <button class="panel-close" type="button" aria-label="Fechar">×</button>
      </div>
      <label class="setting-row setting-zoom">
        <span>Zoom da câmera <output id="settings-zoom-value"></output></span>
        <input id="settings-zoom" type="range" min="${MIN_ZOOM}" max="${MAX_ZOOM}" step="0.05" />
      </label>
      <label class="setting-row"><span>Mostrar nomes</span><input id="settings-names" type="checkbox" /></label>
      <label class="setting-row"><span>Mostrar chat</span><input id="settings-chat" type="checkbox" /></label>
      <label class="setting-row"><span>Mostrar minimapa</span><input id="settings-minimap" type="checkbox" /></label>
      <p class="settings-note">O zoom só muda neste painel — nunca por gestos ou atalhos.</p>
    `;
    parent.appendChild(this.root);

    this.zoomInput = this.root.querySelector("#settings-zoom") as HTMLInputElement;
    this.zoomOutput = this.root.querySelector("#settings-zoom-value") as HTMLOutputElement;
    this.namesInput = this.root.querySelector("#settings-names") as HTMLInputElement;
    this.chatInput = this.root.querySelector("#settings-chat") as HTMLInputElement;
    this.minimapInput = this.root.querySelector("#settings-minimap") as HTMLInputElement;

    this.zoomInput.addEventListener("input", () => {
      this.commit({ ...this.settings, zoom: clampZoom(this.zoomInput.valueAsNumber) });
    });
    this.namesInput.addEventListener("change", () => {
      this.commit({ ...this.settings, showNames: this.namesInput.checked });
    });
    this.chatInput.addEventListener("change", () => {
      this.commit({ ...this.settings, showChat: this.chatInput.checked });
    });
    this.minimapInput.addEventListener("change", () => {
      this.commit({ ...this.settings, showMinimap: this.minimapInput.checked });
    });
    this.root.querySelector(".panel-close")?.addEventListener("click", () => this.toggle(false));
    this.syncControls();
  }

  private commit(next: GameSettings): void {
    this.settings = { ...next, zoom: clampZoom(next.zoom) };
    this.syncControls();
    this.onChange({ ...this.settings });
  }

  private syncControls(): void {
    this.zoomInput.value = String(this.settings.zoom);
    this.zoomOutput.value = `${this.settings.zoom.toFixed(2)}x`;
    this.zoomOutput.textContent = `${this.settings.zoom.toFixed(2)}x`;
    this.namesInput.checked = this.settings.showNames;
    this.chatInput.checked = this.settings.showChat;
    this.minimapInput.checked = this.settings.showMinimap;
  }

  /** Atualiza os controles sem disparar o callback (ex.: valor carregado). */
  setSettings(settings: GameSettings): void {
    this.settings = { ...settings, zoom: clampZoom(settings.zoom) };
    this.syncControls();
  }

  toggle(force?: boolean): void {
    const show = force ?? this.root.style.display === "none";
    this.root.style.display = show ? "block" : "none";
  }

  get isOpen(): boolean {
    return this.root.style.display !== "none";
  }
}
