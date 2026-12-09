import {
  tileToPixelFeet,
  zoneAt,
  type CharacterData,
  type PlayerState,
} from "@harcal/shared";
import type { Game, ViewSize } from "../engine/Game";
import type { AssetManager } from "../engine/AssetManager";
import { Renderer, rotationAngleAt } from "../engine/Renderer";
import { loadMapView, type MapView } from "../maps/MapLoader";
import { ChunkManager } from "../maps/ChunkManager";
import { InputSystem } from "../systems/InputSystem";
import { Camera } from "../systems/Camera";
import {
  loadSettings,
  saveSettings,
  type GameSettings,
} from "../systems/Settings";
import { LocalPlayer } from "../players/LocalPlayer";
import { RemotePlayer } from "../players/RemotePlayer";
import { NetworkClient } from "../network/NetworkClient";
import { AuthClient } from "../network/AuthClient";
import { SocialClient } from "../network/SocialClient";
import { clientConfig } from "../config";
import { InventoryPanel } from "../ui/InventoryPanel";
import { PetsPanel } from "../ui/PetsPanel";
import { QuestsPanel, ShopPanel, StoragePanel } from "../ui/EconomyPanels";
import { ChatPanel } from "../ui/ChatPanel";
import { DialoguePanel, shouldCloseNpcMenu } from "../ui/DialoguePanel";
import { MinimapPanel, type MinimapMarker } from "../ui/Minimap";
import { SettingsPanel } from "../ui/SettingsPanel";
import { SocialPanel } from "../ui/SocialPanel";
import {
  drawCharacter,
  drawGroundItem,
  drawHealthBar,
  drawSorted,
  type CharacterDrawState,
  type Drawable,
} from "../entities/EntityRenderer";
import { logger } from "../logger";

/**
 * Cena do mundo (motor próprio em Canvas):
 * - mapa em tiles com culling pela câmera; objetos por chunks;
 * - Y-sort entre objetos, jogador local e jogadores remotos;
 * - predição local + comandos de entrada ao servidor (Etapa 3);
 * - remotos interpolados; nickname acima de cada personagem;
 * - status e ajuda desenhados em DOM (fora do canvas).
 *
 * A ORQUESTRAÇÃO fica aqui; cada sistema vive no seu módulo
 * (engine/, maps/, systems/, players/, entities/, network/).
 */
export class WorldScene {
  private readonly game: Game;
  private readonly assets: AssetManager;
  private readonly renderer: Renderer;
  private readonly network = new NetworkClient();
  private readonly auth: AuthClient;
  private readonly social: SocialClient;
  private chatPanel: ChatPanel | null = null;
  private socialPanel: SocialPanel | null = null;
  private settingsPanel: SettingsPanel | null = null;
  private dialoguePanel: DialoguePanel | null = null;
  private minimapPanel: MinimapPanel | null = null;
  private settings: GameSettings = loadSettings();
  private appliedZoom = 0;
  private characterId: string | null = null;
  private selectedAppearance = "hero_male";
  private lastShopNpcId: string | null = null;
  private minimapElapsedMs = 0;
  private readonly camera = new Camera();
  private readonly statusEl: HTMLElement | null;

  private mapView: MapView | null = null;
  private chunkManager: ChunkManager | null = null;
  private input: InputSystem | null = null;
  private localPlayer: LocalPlayer | null = null;
  private readonly remotePlayers = new Map<string, RemotePlayer>();
  private readonly remoteAppearances = new Map<string, string>();
  /** NPCs sincronizados (Etapa 5): entidade interpolada + sprite do catálogo. */
  private readonly npcEntities = new Map<string, RemotePlayer>();
  private readonly npcSprites = new Map<string, string>();
  /** Monstros sincronizados (Etapa 6): interpolados como os remotos. */
  private readonly monsterEntities = new Map<string, RemotePlayer>();
  private readonly monsterSprites = new Map<string, string>();
  private readonly monsterHp = new Map<string, { hp: number; maxHp: number; alive: boolean }>();
  private readonly groundItems = new Map<string, { itemId: string; qty: number; x: number; y: number }>();
  private readonly statsEl: HTMLElement | null;
  private inventoryPanel: InventoryPanel | null = null;
  private petsPanel: PetsPanel | null = null;
  private shopPanel: ShopPanel | null = null;
  private storagePanel: StoragePanel | null = null;
  private questsPanel: QuestsPanel | null = null;
  private attrsEl: HTMLElement | null = null;
  /** Pets ativos sincronizados (Etapa 8): interpolados como os remotos. */
  private readonly petEntities = new Map<string, RemotePlayer>();
  private readonly petSprites = new Map<string, string>();
  private lastStatsSignature = "";
  private lastAttackSentAt = 0;
  private readonly zoneEl: HTMLElement | null;
  private currentZone = "";
  private playerName = "";
  private ready = false;

  constructor(game: Game, assets: AssetManager, auth = new AuthClient()) {
    this.game = game;
    this.assets = assets;
    this.auth = auth;
    this.social = new SocialClient(clientConfig.apiUrl, this.auth);
    this.renderer = new Renderer(game.ctx, assets);
    this.statusEl = document.getElementById("status");
    this.zoneEl = document.getElementById("zone");
    this.statsEl = document.getElementById("stats");
  }

  /** Carrega o mapa inicial e prepara a cena. */
  async init(
    mapId = "praca",
    session: { character?: CharacterData; playerName?: string } = {},
  ): Promise<void> {
    this.mapView = await loadMapView(this.assets, this.renderer, mapId);
    this.chunkManager = new ChunkManager(this.mapView.data);
    const spawn = tileToPixelFeet(
      this.mapView.data,
      this.mapView.data.spawn.x,
      this.mapView.data.spawn.y,
    );
    this.playerName =
      session.character?.name ??
      session.playerName ??
      `player-${Math.floor(Math.random() * 10000)}`;
    this.characterId = session.character?.id ?? null;
    this.selectedAppearance = session.character?.appearance ?? "hero_male";
    this.camera.zoom = this.settings.zoom;
    this.localPlayer = new LocalPlayer(this.mapView.data, this.playerName, spawn.x, spawn.y);
    this.input = new InputSystem(this.game.canvas);
    const petsEl = document.getElementById("pets");
    if (petsEl) {
      this.petsPanel = new PetsPanel(petsEl, {
        summon: (petId) => this.network.sendPetSummon(petId),
        dismiss: () => this.network.sendPetDismiss(),
      });
    }
    const shopEl = document.getElementById("shop");
    if (shopEl) {
      this.shopPanel = new ShopPanel(shopEl, {
        buy: (npcId, itemId) => this.network.sendShopBuy(npcId, itemId),
        sell: (npcId, rowId) => this.network.sendShopSell(npcId, rowId),
        close: () => this.shopPanel?.hide(),
      });
    }
    const storageEl = document.getElementById("storage");
    if (storageEl) {
      this.storagePanel = new StoragePanel(storageEl, {
        deposit: (rowId, qty) => this.network.sendStorageDeposit(rowId, qty),
        withdraw: (rowId, qty) => this.network.sendStorageWithdraw(rowId, qty),
      });
    }
    const questsEl = document.getElementById("quests");
    if (questsEl) {
      this.questsPanel = new QuestsPanel(questsEl, {
        accept: (questId) => this.network.sendQuestAccept(questId),
        turnin: (questId) => this.network.sendQuestTurnin(questId),
      });
    }
    // Chat e social (Etapa 10): painel social na tecla O. A sessão
    // é resolvida pela tela inicial (Etapa 11), que compartilha esta
    // mesma instância de AuthClient.
    this.chatPanel = new ChatPanel(document.body, this.network);
    this.socialPanel = new SocialPanel(
      document.body,
      this.social,
      this.network,
      () => this.auth.isLoggedIn,
    );
    // Interface (Etapa 11): configurações (único lugar do zoom),
    // minimapa e menu de NPC.
    this.settingsPanel = new SettingsPanel(document.body, this.settings, (next) => {
      this.settings = saveSettings(next);
      this.settingsPanel?.setSettings(this.settings);
      this.applySettings();
    });
    document
      .getElementById("settings-button")
      ?.addEventListener("click", () => this.settingsPanel?.toggle());
    this.minimapPanel = new MinimapPanel(document.body);
    this.dialoguePanel = new DialoguePanel(document.body, {
      openShop: () => this.shopPanel?.open(),
      openQuests: () => this.questsPanel?.open(),
      openStorage: () => this.storagePanel?.open(),
      close: () => undefined,
    });
    this.applySettings();
    // Pontos de evolução: botões +1 por atributo (o servidor valida).
    this.attrsEl = document.getElementById("attrs");
    if (this.attrsEl) {
      const mk = (label: string, attr: "attack" | "defense" | "maxHp"): HTMLButtonElement => {
        const b = document.createElement("button");
        b.textContent = label;
        b.addEventListener("click", () => this.network.sendAllocatePoint(attr));
        return b;
      };
      const label = document.createElement("span");
      label.id = "attrs-label";
      label.style.color = "#ffd54a";
      label.style.fontSize = "12px";
      label.style.marginRight = "6px";
      this.attrsEl.append(label, mk("+ Ataque", "attack"), mk("+ Defesa", "defense"), mk("+ Vida", "maxHp"));
      this.attrsEl.style.display = "none";
    }
    const invEl = document.getElementById("inventory");
    if (invEl) {
      this.inventoryPanel = new InventoryPanel(
        invEl,
        {
          equip: (rowId) => this.network.sendEquip(rowId),
          unequip: (slot) => this.network.sendUnequip(slot),
          useItem: (rowId) => this.network.sendUseItem(rowId),
        },
        // Ícone real do item: para os itens do Pacote 05, o itemId é
        // o id do ícone no catalogo-itens (carregado no BootScene);
        // itens legados sem entrada no catálogo caem no glifo.
        (item) => {
          const asset = this.assets.getAsset(item.itemId);
          return asset && asset.entry.category === "item"
            ? `assets/${asset.entry.sheet}`
            : undefined;
        },
      );
    }
    // Tecla F: conversar com o NPC mais próximo (o servidor valida).
    // Espaço/J: atacar (o servidor escolhe o alvo e calcula o dano).
    // G: pegar o item de chão mais próximo. I: abre/fecha o inventário.
    window.addEventListener("keydown", (ev) => {
      if (ev.code === "KeyF") this.talkToNearestNpc();
      if (ev.code === "KeyI") this.inventoryPanel?.toggle();
      if (ev.code === "KeyB") this.storagePanel?.toggle();
      if (ev.code === "KeyM") this.questsPanel?.toggle();
      if (ev.code === "KeyO") this.socialPanel?.toggle();
      if (ev.code === "KeyC") this.settingsPanel?.toggle();
      if (ev.code === "Enter" && this.chatPanel && !this.chatPanel.isTyping) {
        ev.preventDefault();
        this.chatPanel.focus();
      }
      if (ev.code === "KeyG") this.pickupNearestGroundItem();
      if (ev.code === "Space" || ev.code === "KeyJ") {
        const now = performance.now();
        if (now - this.lastAttackSentAt >= 200) {
          this.lastAttackSentAt = now;
          this.network.sendAttack();
        }
      }
    });
    const view = this.game.view;
    this.camera.snapTo(spawn.x, spawn.y, view.width, view.height, this.mapView.pixelWidth, this.mapView.pixelHeight);
    this.ready = true;
    void this.connect();
  }

  private setStatus(text: string): void {
    if (this.statusEl) this.statusEl.textContent = text;
    logger.info("Status", { text });
  }

  /** Pega o item de chão mais próximo (o servidor valida distância/espaço). */
  private pickupNearestGroundItem(): void {
    if (!this.localPlayer) return;
    let bestId: string | null = null;
    let bestDist = 56;
    for (const [id, item] of this.groundItems) {
      const d = Math.hypot(item.x - this.localPlayer.x, item.y - this.localPlayer.y);
      if (d <= bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    if (bestId) this.network.sendPickup(bestId);
  }

  /** Conversa com o NPC mais próximo (até ~3 tiles); o servidor decide. */
  private talkToNearestNpc(): void {
    if (!this.localPlayer) return;
    let bestId: string | null = null;
    let bestDist = 96;
    for (const [id, npc] of this.npcEntities) {
      const d = Math.hypot(npc.x - this.localPlayer.x, npc.y - this.localPlayer.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    if (bestId) this.network.sendTalk(bestId);
  }

  /** Portal (Etapa 5): troca de sala + carrega o novo mapa. */
  private async handlePortal(toMap: string, code: string): Promise<void> {
    if (!this.mapView) return;
    this.setStatus("Atravessando o portal...");
    try {
      await this.network.transfer(toMap, code, this.playerName, {
        token: this.auth.token ?? undefined,
        characterId: this.characterId ?? undefined,
      });
      this.mapView = await loadMapView(this.assets, this.renderer, toMap);
      this.chunkManager = new ChunkManager(this.mapView.data);
      this.remotePlayers.clear();
      this.remoteAppearances.clear();
      this.dialoguePanel?.hide();
      this.npcEntities.clear();
      this.npcSprites.clear();
      this.monsterEntities.clear();
      this.monsterSprites.clear();
      this.monsterHp.clear();
      this.groundItems.clear();
      this.petEntities.clear();
      this.petSprites.clear();
      const own = this.network.getOwnPlayer();
      const spawn = own
        ? { x: own.x, y: own.y }
        : tileToPixelFeet(this.mapView.data, this.mapView.data.spawn.x, this.mapView.data.spawn.y);
      this.localPlayer = new LocalPlayer(this.mapView.data, this.playerName, spawn.x, spawn.y);
      const view = this.game.view;
      this.camera.snapTo(spawn.x, spawn.y, view.width, view.height, this.mapView.pixelWidth, this.mapView.pixelHeight);
      this.setStatus(`Você chegou: ${this.mapView.data.name}`);
    } catch (err) {
      this.setStatus("O portal falhou — tente de novo.");
      logger.error("Falha na transferência de portal", err);
    }
  }

  private async connect(): Promise<void> {
    this.network.onPortal = (msg) => {
      void this.handlePortal(msg.toMap, msg.code);
    };
    this.network.onDialogue = (msg) => {
      this.dialoguePanel?.show(msg, this.lastShopNpcId === msg.npcId);
    };
    this.network.onSystem = (msg) => {
      this.setStatus(msg.text);
    };
    this.network.onInventory = (msg) => {
      this.inventoryPanel?.update(msg);
      this.shopPanel?.setBackpack(msg.items);
      this.storagePanel?.setBackpack(msg.items);
    };
    this.network.onPets = (msg) => {
      this.petsPanel?.update(msg);
    };
    this.network.onShop = (msg) => {
      this.lastShopNpcId = msg.npcId;
      if (this.dialoguePanel?.currentNpcId === msg.npcId) {
        this.dialoguePanel.setShopAvailable(true);
      }
      this.shopPanel?.show(msg);
    };
    this.network.onShopResult = (msg) => {
      this.setStatus(msg.message);
    };
    this.network.onStorage = (msg) => {
      this.storagePanel?.setStorage(msg);
    };
    this.network.onQuests = (msg) => {
      this.questsPanel?.update(msg);
    };
    this.network.onChat = (msg) => {
      this.chatPanel?.addMessage(msg);
    };
    this.network.onPartyUpdate = (msg) => {
      this.socialPanel?.setParty(msg);
    };
    this.network.onPartyInvited = (msg) => {
      this.socialPanel?.setInvite(msg.fromName);
      this.setStatus(`${msg.fromName} convidou você para uma party (tecla O).`);
    };
    this.network.onDisconnected = () => {
      this.setStatus("Conexão caiu — tentando reconectar...");
      void this.tryReconnect();
    };
    try {
      await this.network.connect(this.playerName, {
        token: this.auth.token ?? undefined,
        characterId: this.characterId ?? undefined,
        mapId: this.mapView?.data.id,
      });
      this.setStatus(`Conectado como ${this.playerName} (sessão ${this.network.sessionId ?? "?"})`);
      const own = this.network.getOwnPlayer();
      if (own && this.localPlayer) this.localPlayer.setPosition(own.x, own.y);
    } catch {
      this.setStatus("Servidor offline — andando localmente. Suba com: npm run dev:server");
    }
  }

  private async tryReconnect(): Promise<void> {
    for (let attempt = 0; attempt < 5; attempt++) {
      await new Promise((r) => setTimeout(r, 1200));
      const room = await this.network.reconnect();
      if (room) {
        this.setStatus(`Reconectado (sessão ${this.network.sessionId ?? "?"})`);
        return;
      }
    }
    this.setStatus("Reconexão falhou — recarregue a página para entrar de novo.");
  }

  update(dtMs: number): void {
    if (!this.ready || !this.localPlayer || !this.input || !this.mapView) return;
    const vec = this.input.getVector();
    this.localPlayer.update(dtMs, vec);
    this.network.sendInput(vec.x, vec.y);
    const own = this.network.getOwnPlayer();
    if (own) this.localPlayer.reconcile(own.x, own.y);
    this.chunkManager?.update(this.localPlayer.x, this.localPlayer.y);
    const view = this.game.view;
    this.camera.follow(
      this.localPlayer.x,
      this.localPlayer.y,
      view.width,
      view.height,
      this.mapView.pixelWidth,
      this.mapView.pixelHeight,
      dtMs,
    );
    this.syncRemotePlayers(dtMs);
    this.syncNpcs(dtMs);
    this.syncMonsters(dtMs);
    this.syncPets(dtMs);
    this.updateNpcMenu();
    this.updateMinimap(dtMs);
    this.updateStatsHud();
    // Zona atual (nome exibido no HUD; vem dos dados do mapa).
    const zone = zoneAt(this.mapView.data, this.localPlayer.x, this.localPlayer.y);
    const zoneName = zone?.name ?? this.mapView.data.name;
    if (zoneName !== this.currentZone) {
      this.currentZone = zoneName;
      if (this.zoneEl) this.zoneEl.textContent = `📍 ${zoneName}`;
    }
  }

  /** Sincroniza monstros e itens de chão do estado (Etapa 6). */
  private syncMonsters(dtMs: number): void {
    const monsters = this.network.getMonsters();
    if (monsters) {
      const seen = new Set<string>();
      monsters.forEach((monster, key) => {
        seen.add(key);
        this.monsterHp.set(key, {
          hp: monster.hp,
          maxHp: monster.maxHp,
          alive: monster.alive,
        });
        if (!monster.alive) {
          this.monsterEntities.delete(key);
          return;
        }
        let entity = this.monsterEntities.get(key);
        if (!entity) {
          entity = new RemotePlayer("", monster.x, monster.y);
          this.monsterEntities.set(key, entity);
          this.monsterSprites.set(key, monster.sprite);
        }
        entity.setTarget(monster.x, monster.y);
        entity.update(dtMs);
      });
      for (const key of [...this.monsterEntities.keys()]) {
        if (!seen.has(key)) {
          this.monsterEntities.delete(key);
          this.monsterSprites.delete(key);
          this.monsterHp.delete(key);
        }
      }
    }
    const items = this.network.getGroundItems();
    if (items) {
      const seenItems = new Set<string>();
      items.forEach((item, key) => {
        seenItems.add(key);
        this.groundItems.set(key, {
          itemId: item.itemId,
          qty: item.qty,
          x: item.x,
          y: item.y,
        });
      });
      for (const key of [...this.groundItems.keys()]) {
        if (!seenItems.has(key)) this.groundItems.delete(key);
      }
    }
  }

  /** Sincroniza os pets ativos do estado (Etapa 8). */
  private syncPets(dtMs: number): void {
    const pets = this.network.getPets();
    if (!pets) return;
    const seen = new Set<string>();
    pets.forEach((pet, key) => {
      seen.add(key);
      let entity = this.petEntities.get(key);
      if (!entity) {
        entity = new RemotePlayer(pet.name, pet.x, pet.y);
        this.petEntities.set(key, entity);
        this.petSprites.set(key, pet.sprite);
      }
      entity.setTarget(pet.x, pet.y);
      entity.update(dtMs);
    });
    for (const key of [...this.petEntities.keys()]) {
      if (!seen.has(key)) {
        this.petEntities.delete(key);
        this.petSprites.delete(key);
      }
    }
  }

  /** HUD de combate: barras e números de vida/XP/nível/moedas. */
  private updateStatsHud(): void {
    const own = this.network.getOwnPlayer();
    if (!own || !this.statsEl) return;
    const hpFrac =
      own.maxHp > 0 ? Math.min(1, Math.max(0, own.hp / own.maxHp)) : 0;
    const xpFrac = Math.min(1, Math.max(0, own.xpProgress ?? 0));
    const signature = [
      Math.ceil(own.hp),
      own.maxHp,
      own.level,
      own.xp,
      own.coins,
      own.attributePoints,
      hpFrac.toFixed(3),
      xpFrac.toFixed(3),
    ].join("|");
    if (signature !== this.lastStatsSignature) {
      this.lastStatsSignature = signature;
      this.ensureStatsHud();
      const hpFill = this.statsEl.querySelector<HTMLElement>(".hp-fill");
      if (hpFill) hpFill.style.width = `${hpFrac * 100}%`;
      const xpFill = this.statsEl.querySelector<HTMLElement>(".xp-fill");
      if (xpFill) xpFill.style.width = `${xpFrac * 100}%`;
      const main = this.statsEl.querySelector<HTMLElement>(".hud-main");
      if (main) {
        main.textContent = `❤ ${Math.ceil(own.hp)}/${own.maxHp} · Nível ${own.level} · 🪙 ${own.coins}`;
      }
      const sub = this.statsEl.querySelector<HTMLElement>(".hud-sub");
      if (sub) sub.textContent = `XP ${own.xp} (${Math.floor(xpFrac * 100)}% do nível)`;
    }
    if (this.attrsEl) {
      const show = own.attributePoints > 0;
      this.attrsEl.style.display = show ? "block" : "none";
      if (show) {
        const label = this.attrsEl.querySelector("#attrs-label");
        if (label) label.textContent = `⭐ ${own.attributePoints} ponto(s) de evolução:`;
      }
    }
  }

  /** Monta a estrutura das barras do HUD uma única vez. */
  private ensureStatsHud(): void {
    if (!this.statsEl || this.statsEl.querySelector(".hud-bars")) return;
    this.statsEl.innerHTML = `
      <div class="hud-main"></div>
      <div class="hud-bars">
        <div class="hud-bar"><div class="hud-bar-fill hp-fill"></div></div>
        <div class="hud-bar"><div class="hud-bar-fill xp-fill"></div></div>
      </div>
      <div class="hud-sub"></div>
    `;
  }

  /** Aplica as configurações locais (zoom só muda pelas Configurações). */
  private applySettings(): void {
    const zoomChanged = Math.abs(this.appliedZoom - this.settings.zoom) > 0.001;
    this.camera.zoom = this.settings.zoom;
    this.appliedZoom = this.settings.zoom;
    this.chatPanel?.setVisible(this.settings.showChat);
    this.minimapPanel?.setVisible(this.settings.showMinimap);
    if (zoomChanged && this.localPlayer && this.mapView) {
      const view = this.game.view;
      this.camera.snapTo(
        this.localPlayer.x,
        this.localPlayer.y,
        view.width,
        view.height,
        this.mapView.pixelWidth,
        this.mapView.pixelHeight,
      );
    }
  }

  /** Fecha o menu de NPC quando o jogador se afasta (ou o NPC some). */
  private updateNpcMenu(): void {
    if (!this.dialoguePanel?.isOpen || !this.localPlayer) return;
    const npcId = this.dialoguePanel.currentNpcId;
    const npc = npcId ? this.npcEntities.get(npcId) : undefined;
    if (!npc) {
      this.dialoguePanel.hide();
      return;
    }
    const distance = Math.hypot(npc.x - this.localPlayer.x, npc.y - this.localPlayer.y);
    if (shouldCloseNpcMenu(distance)) this.dialoguePanel.hide();
  }

  /** Atualiza o minimapa ~6x/s com as entidades conhecidas. */
  private updateMinimap(dtMs: number): void {
    if (!this.minimapPanel || !this.mapView || !this.localPlayer) return;
    if (!this.settings.showMinimap) return;
    this.minimapElapsedMs += dtMs;
    if (this.minimapElapsedMs < 150) return;
    this.minimapElapsedMs = 0;
    const markers: MinimapMarker[] = [
      { x: this.localPlayer.x, y: this.localPlayer.y, kind: "local" },
    ];
    for (const player of this.remotePlayers.values()) {
      markers.push({ x: player.x, y: player.y, kind: "player" });
    }
    for (const npc of this.npcEntities.values()) {
      markers.push({ x: npc.x, y: npc.y, kind: "npc" });
    }
    for (const monster of this.monsterEntities.values()) {
      markers.push({ x: monster.x, y: monster.y, kind: "monster" });
    }
    for (const pet of this.petEntities.values()) {
      markers.push({ x: pet.x, y: pet.y, kind: "pet" });
    }
    this.minimapPanel.update(this.mapView.data, markers);
  }

  /** Asset do catálogo correspondente à aparência persistida. */
  private assetForAppearance(appearance?: string) {
    // As aparências do catálogo compartilhado SÃO os ids dos assets
    // do Pacote 03 (ex.: "hero_male", "hero_knight") — sem tradução.
    return (
      this.assets.getAsset(appearance ?? "") ?? this.assets.getAsset("hero_male")
    );
  }

  /**
   * Coleta os posicionamentos (decoração + construções) do mapa que
   * intersectam a vista, como desenháveis em Y-sort.
   * - Decoração: a ÂNCORA do manifest cai no centro-inferior do tile
   *   (convenção do Pacote 02); grupos em loop (tocha, fonte...)
   *   alternam os frames `<grupo>_N` com o tempo.
   * - Construções: a imagem cobre a pegada a partir do tile
   *   superior-esquerdo (convenção do Pacote 05).
   */
  private collectPlacements(
    view: { x: number; y: number; w: number; h: number },
    drawables: Drawable[],
  ): void {
    const data = this.mapView?.data;
    if (!data) return;
    const tileSize = data.tileSize;
    const now = performance.now();
    const visible = (x: number, y: number, w: number, h: number) =>
      x + w >= view.x - 64 && x <= view.x + view.w + 64 &&
      y + h >= view.y - 64 && y <= view.y + view.h + 64;

    for (const p of data.decor ?? []) {
      let asset = this.assets.getAsset(p.asset);
      if (!asset) continue;
      const entry = asset.entry;
      if (entry.animGroup && entry.animFrames) {
        const frame = Math.floor(now / 250) % entry.animFrames;
        asset = this.assets.getAsset(`${entry.animGroup}_${frame + 1}`) ?? asset;
      }
      const rect = asset.frameRect(0);
      const anchor = asset.entry.anchor ?? { x: rect.w / 2, y: rect.h };
      const dx = p.x * tileSize + tileSize / 2 - anchor.x;
      const dy = (p.y + 1) * tileSize - anchor.y;
      if (!visible(dx, dy, rect.w, rect.h)) continue;
      const assetId = asset.entry.id;
      drawables.push({
        sortY: (p.y + 1) * tileSize,
        draw: () => {
          this.renderer.drawSprite({ asset: assetId, frame: 0, x: dx, y: dy });
        },
      });
    }
    for (const p of data.buildings ?? []) {
      const asset = this.assets.getAsset(p.asset);
      if (!asset) continue;
      const rect = asset.frameRect(0);
      const dx = p.x * tileSize;
      const dy = p.y * tileSize;
      if (!visible(dx, dy, rect.w, rect.h)) continue;
      const footH = asset.entry.footprint?.h ?? Math.round(rect.h / tileSize);
      drawables.push({
        sortY: (p.y + footH) * tileSize,
        draw: () => {
          this.renderer.drawSprite({ asset: p.asset, frame: 0, x: dx, y: dy });
        },
      });
      // Peça rotativa do catálogo (ex.: pás do moinho): gira sem
      // parar em torno do centro dela, encaixada no ponto de
      // montagem da construção — desenhada logo após o corpo
      // (sortY + 1) para ficar à frente dele.
      const part = asset.entry.rotatingPart;
      if (part && this.assets.getAsset(part.asset)) {
        const cx = dx + part.mount.x;
        const cy = dy + part.mount.y;
        drawables.push({
          sortY: (p.y + footH) * tileSize + 1,
          draw: () => {
            this.renderer.drawSpriteRotated({
              asset: part.asset,
              frame: 0,
              cx,
              cy,
              center: part.center,
              angleRad: rotationAngleAt(now, part.periodMs),
            });
          },
        });
      }
    }
  }

  /** Respeita a configuração de mostrar/ocultar nomes ao desenhar. */
  private displayState(state: CharacterDrawState): CharacterDrawState {
    return this.settings.showNames ? state : { ...state, name: undefined };
  }

  /** Sincroniza os NPCs do estado (interpolação igual à dos remotos). */
  private syncNpcs(dtMs: number): void {
    const npcs = this.network.getNpcs();
    if (!npcs) return;
    const seen = new Set<string>();
    npcs.forEach((npc, key) => {
      seen.add(key);
      let entity = this.npcEntities.get(key);
      if (!entity) {
        entity = new RemotePlayer(npc.name, npc.x, npc.y);
        this.npcEntities.set(key, entity);
        this.npcSprites.set(key, npc.sprite);
      }
      entity.setTarget(npc.x, npc.y);
      entity.update(dtMs);
    });
    for (const key of [...this.npcEntities.keys()]) {
      if (!seen.has(key)) {
        this.npcEntities.delete(key);
        this.npcSprites.delete(key);
      }
    }
  }

  private syncRemotePlayers(dtMs: number): void {
    const players = this.network.getPlayers();
    if (!players) return;
    const myId = this.network.sessionId;
    const seen = new Set<string>();
    players.forEach((player: PlayerState, key: string) => {
      if (key === myId) return;
      seen.add(key);
      let remote = this.remotePlayers.get(key);
      if (!remote) {
        remote = new RemotePlayer(player.name, player.x, player.y);
        this.remotePlayers.set(key, remote);
        logger.info("Jogador remoto apareceu", { key, name: player.name });
      }
      this.remoteAppearances.set(key, player.appearance ?? "hero_male");
      remote.setTarget(player.x, player.y);
      remote.update(dtMs);
    });
    for (const key of [...this.remotePlayers.keys()]) {
      if (!seen.has(key)) {
        this.remotePlayers.delete(key);
        this.remoteAppearances.delete(key);
      }
    }
  }

  render(ctx: CanvasRenderingContext2D, view: ViewSize): void {
    // Fundo fora do mapa.
    ctx.fillStyle = "#0b0e14";
    ctx.fillRect(0, 0, view.width, view.height);
    if (!this.ready || !this.mapView || !this.localPlayer) {
      ctx.fillStyle = "#ffffff";
      ctx.font = "16px system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("Carregando o mundo...", 16, 24);
      return;
    }

    const cam = this.camera;
    const rect = cam.viewRect(view.width, view.height);
    ctx.save();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(-rect.x, -rect.y);

    // Chão (só os tiles visíveis, via Renderer.drawTile + catálogo).
    this.mapView.drawGround(rect);

    // Desenháveis com Y-sort: objetos dos chunks + personagens.
    const heroAsset = this.assets.getAsset("hero_male");
    const drawables: Drawable[] = [];
    for (const obj of this.chunkManager?.collectObjects() ?? []) {
      drawables.push({
        sortY: obj.y,
        draw: () => {
          this.renderer.drawTile({
            tileset: this.mapView!.tilesetName,
            tileId: obj.tileId,
            x: obj.x - 16,
            y: obj.y - 32,
          });
        },
      });
    }
    // Posicionamentos dos pacotes (decoração/construções): desenhados
    // pelo catálogo com a âncora do manifest, também em Y-sort.
    this.collectPlacements(rect, drawables);
    // Itens caídos no chão (por baixo das entidades).
    for (const item of this.groundItems.values()) {
      drawGroundItem(ctx, item.x, item.y, performance.now());
    }
    if (heroAsset) {
      for (const [monsterId, monster] of this.monsterEntities) {
        const asset = this.assets.getAsset(this.monsterSprites.get(monsterId) ?? "") ?? heroAsset;
        const hpInfo = this.monsterHp.get(monsterId);
        drawables.push({
          sortY: monster.y,
          draw: (c) => {
            drawCharacter(c, asset, this.displayState(monster));
            if (hpInfo && hpInfo.maxHp > 0) {
              drawHealthBar(c, monster.x, monster.y - 40, 30, hpInfo.hp / hpInfo.maxHp);
            }
          },
        });
      }
      for (const [petId, pet] of this.petEntities) {
        const asset = this.assets.getAsset(this.petSprites.get(petId) ?? "") ?? heroAsset;
        drawables.push({
          sortY: pet.y,
          draw: (c) => drawCharacter(c, asset, this.displayState(pet)),
        });
      }
      for (const [npcId, npc] of this.npcEntities) {
        const asset = this.assets.getAsset(this.npcSprites.get(npcId) ?? "") ?? heroAsset;
        drawables.push({
          sortY: npc.y,
          draw: (c) => drawCharacter(c, asset, this.displayState(npc)),
        });
      }
      for (const [remoteId, remote] of this.remotePlayers) {
        const asset =
          this.assetForAppearance(this.remoteAppearances.get(remoteId)) ?? heroAsset;
        drawables.push({
          sortY: remote.y,
          draw: (c) => drawCharacter(c, asset, this.displayState(remote)),
        });
      }
      const local = this.localPlayer;
      const localAsset = this.assetForAppearance(this.selectedAppearance) ?? heroAsset;
      drawables.push({
        sortY: local.y,
        draw: (c) => drawCharacter(c, localAsset, this.displayState(local)),
      });
    }
    drawSorted(ctx, drawables);
    ctx.restore();

    // Joystick (screen-space).
    const joy = this.input?.joystick;
    if (joy?.active) {
      ctx.beginPath();
      ctx.arc(joy.baseX, joy.baseY, 52, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(0,0,0,0.28)";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(joy.knobX, joy.knobY, 22, 0, Math.PI * 2);
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.fill();
    }
  }
}
