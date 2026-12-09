/**
 * Testes da Etapa 11 (interface): configurações (zoom limitado e
 * persistido), minimapa (cores/layout/projeção/desenho) e regra de
 * fechamento do menu de NPC. Tudo puro, sem DOM.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SETTINGS,
  clampZoom,
  loadSettings,
  normalizeSettings,
  saveSettings,
  type SettingsStorage,
} from "../src/systems/Settings";
import {
  drawMinimap,
  minimapLayout,
  minimapTileColor,
  worldToMinimap,
  type MinimapMarker,
} from "../src/ui/Minimap";
import { shouldCloseNpcMenu } from "../src/ui/DialoguePanel";
import type { MapData } from "@harcal/shared";

class MemoryStorage implements SettingsStorage {
  private readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

test("configurações: zoom é limitado à faixa e aos passos permitidos", () => {
  assert.equal(clampZoom(1), 1);
  assert.equal(clampZoom(0.1), 0.6);
  assert.equal(clampZoom(99), 2.5);
  assert.equal(clampZoom(1.03), 1.05);
  assert.equal(clampZoom("abc"), DEFAULT_SETTINGS.zoom);
  assert.equal(clampZoom(Number.NaN), DEFAULT_SETTINGS.zoom);
});

test("configurações: normalização tolera dados inválidos", () => {
  assert.deepEqual(normalizeSettings(null), { ...DEFAULT_SETTINGS });
  assert.deepEqual(normalizeSettings("lixo"), { ...DEFAULT_SETTINGS });
  assert.deepEqual(
    normalizeSettings({ zoom: 3, showNames: false, showChat: "sim" }),
    { zoom: 2.5, showNames: false, showChat: true, showMinimap: true },
  );
});

test("configurações: salvar e recarregar mantém os valores", () => {
  const storage = new MemoryStorage();
  const saved = saveSettings(
    { zoom: 1.5, showNames: false, showChat: true, showMinimap: false },
    storage,
  );
  assert.deepEqual(loadSettings(storage), saved);
  // JSON corrompido cai para os padrões, sem quebrar o cliente.
  storage.setItem("harcal:settings", "{quebrado");
  assert.deepEqual(loadSettings(storage), { ...DEFAULT_SETTINGS });
  // Sem storage (SSR/teste), salvar devolve o valor normalizado.
  assert.equal(saveSettings({ ...DEFAULT_SETTINGS, zoom: 9 }, null).zoom, 2.5);
});

const miniMap: MapData = {
  id: "mini",
  name: "Mini",
  width: 4,
  height: 3,
  tileSize: 32,
  tilesetImage: "tiles.png",
  tiles: [0, 1, 2, 3, 4, 5, 6, 7, 8, 0, 1, 2],
  objects: [-1, -1, -1, -1, -1, 6, -1, -1, -1, -1, -1, -1],
  solidTiles: [2, 5, 6, 7],
  portals: [],
  npcs: [],
  zones: [],
  monsterSpawns: [],
  spawn: { x: 1, y: 1 },
};

test("minimapa: cores por tile e prioridade do objeto", () => {
  assert.equal(minimapTileColor(2), "#3d78c2"); // água
  assert.equal(minimapTileColor(0), "#3f9e4d"); // grama
  assert.equal(minimapTileColor(0, 6), "#1b5e20"); // árvore sobre a grama
  assert.equal(minimapTileColor(999), "#263238"); // desconhecido
});

test("minimapa: layout proporcional e projeção de posição", () => {
  const layout = minimapLayout(miniMap, 168, 168);
  assert.equal(layout.cell, 42); // 168/4 (largura manda)
  assert.equal(layout.width, 168);
  assert.equal(layout.height, 126);
  assert.equal(layout.offsetY, 21);
  // Centro do tile (1,1) em pixels do mundo = (48, 48).
  const point = worldToMinimap(miniMap, 48, 48, 168, 168);
  assert.equal(point.x, 63);
  assert.equal(point.y, 84);
});

test("minimapa: desenho cobre todos os tiles e os marcadores", () => {
  const fills: Array<{ style: unknown; w: number; h: number }> = [];
  let arcs = 0;
  const ctx = {
    fillStyle: "",
    fillRect(_x: number, _y: number, w: number, h: number) {
      fills.push({ style: this.fillStyle, w, h });
    },
    beginPath() {},
    arc() {
      arcs += 1;
    },
    fill() {},
  };
  const markers: MinimapMarker[] = [
    { x: 48, y: 48, kind: "local" },
    { x: 96, y: 32, kind: "npc" },
  ];
  drawMinimap(ctx, miniMap, markers, 168, 168);
  // 1 fundo + 12 tiles.
  assert.equal(fills.length, 13);
  assert.equal(arcs, 2);
});

test("menu de NPC: fecha ao se afastar além do limite", () => {
  assert.equal(shouldCloseNpcMenu(50), false);
  assert.equal(shouldCloseNpcMenu(120), false);
  assert.equal(shouldCloseNpcMenu(121), true);
  assert.equal(shouldCloseNpcMenu(Number.NaN), true);
});

// ---------------------------------------------------------------------------
// Painel de inventário: ÍCONE REAL do item (Pacote 05) com fallback
// para o glifo da categoria. O painel é DOM; aqui um stub mínimo de
// document/elementos cobre o que ele usa (createElement, className,
// textContent, appendChild, addEventListener, style, innerHTML).
// ---------------------------------------------------------------------------
class FakeEl {
  className = "";
  textContent = "";
  title = "";
  src = "";
  alt = "";
  width = 0;
  height = 0;
  innerHTML = "";
  style: Record<string, string> = {};
  children: FakeEl[] = [];
  constructor(readonly tag: string) {}
  appendChild(child: FakeEl): FakeEl {
    this.children.push(child);
    return child;
  }
  addEventListener(): void {}
}

test("inventário: ícone real do catálogo quando existe; glifo é o fallback", async () => {
  const { InventoryPanel } = await import("../src/ui/InventoryPanel");
  const g = globalThis as unknown as { document?: unknown };
  const previous = g.document;
  g.document = { createElement: (tag: string) => new FakeEl(tag) };
  try {
    const root = new FakeEl("div") as unknown as HTMLElement;
    const icons: Record<string, string> = {
      espada_fogo: "assets/items/armas/espada_fogo.png",
    };
    const panel = new InventoryPanel(
      root,
      { equip: () => {}, unequip: () => {}, useItem: () => {} },
      (item) => icons[item.itemId],
    );
    panel.update({
      capacity: 24,
      items: [
        { rowId: "r1", itemId: "espada_fogo", name: "Espada de fogo", category: "weapon", qty: 1, stackable: false, equippedSlot: null },
        { rowId: "r2", itemId: "pocao-pequena", name: "Poção pequena", category: "potion", qty: 2, stackable: true, equippedSlot: null, heal: 25 },
      ],
    });
    const rootEl = root as unknown as FakeEl;
    const buttons = rootEl.children.filter((c) => c.className === "inv-item");
    assert.equal(buttons.length, 2);
    // Item do Pacote 05: <img> com o ícone real + nome, sem glifo.
    const img = buttons[0]!.children.find((c) => c.tag === "img");
    assert.ok(img, "item do pacote deveria renderizar <img> do ícone");
    assert.equal(img.src, "assets/items/armas/espada_fogo.png");
    assert.equal(img.className, "inv-icon");
    const span = buttons[0]!.children.find((c) => c.tag === "span");
    assert.equal(span?.textContent, "Espada de fogo");
    assert.equal(buttons[0]!.textContent, "", "sem glifo quando há ícone real");
    // Item legado sem ícone no catálogo: glifo da categoria (fallback).
    assert.ok(buttons[1]!.textContent.startsWith("🧪"), "legado mantém o glifo");
    assert.ok(buttons[1]!.textContent.includes("Poção pequena ×2"));
  } finally {
    g.document = previous;
  }
});
