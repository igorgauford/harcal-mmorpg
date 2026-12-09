/**
 * Gerador das CONFIGURAÇÕES DE JOGO do servidor a partir dos
 * catálogos de arte aprovados (regra 8: config externa, sem hardcode
 * na lógica). Lê os manifests em `assets/` (somente leitura) e grava:
 *
 * - server/data/monsters.json — TODOS os monstros do Pacote 04
 *   (64), com id/sprite = id real do pacote e atributos derivados
 *   do TIER do manifest pela tabela abaixo (balanceamento inicial).
 * - server/data/pets.json — as 22 espécies de pets do Pacote 04,
 *   raridade pelo tier, passivas rotativas, 3 espécies chocáveis e
 *   as cadeias de evolução entre espécies reais.
 * - server/data/items.json — MANTÉM os itens das Etapas 7/9 e
 *   ACRESCENTA os itens do Pacote 05 (base + expansão = 172; slot/
 *   categoria traduzidos do manifest, bônus e preço pela tabela de
 *   tier abaixo, campo `icon` = id do ícone no catálogo do cliente).
 *   A expansão trouxe os slots NOVOS `brinco` e `pulseira`: o sistema
 *   de equipamentos é genérico sobre `ItemDef.slot` (a coluna
 *   `equipped_slot` é texto livre, sem enum no banco), então os dois
 *   entraram como slots equipáveis de verdade — ver EquipSlot em
 *   server/src/items/catalog.ts.
 *
 * Exceções de continuidade (testes de combate/economia dependem):
 * - slime_verde usa EXATAMENTE os atributos do slime original;
 * - morcego e esqueleto idem (o esqueleto da caverna precisa do
 *   ataque 12 para a morte/respawn do teste de combate).
 *
 * Uso: node tools/gen-game-configs.mjs
 */
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));
const writeJson = (p, data) => writeFileSync(p, JSON.stringify(data));

// ---------------------------------------------------------------------------
// MONSTROS — atributos por tier (1 = inicial ... 5 = chefe)
// ---------------------------------------------------------------------------
const TIER_STATS = {
  1: { maxHp: 20, attack: 3, defense: 0, speed: 45, aggroRange: 110, attackRange: 40, attackCooldownMs: 1200, xpReward: 12, coins: [1, 3], respawnMs: 8000 },
  2: { maxHp: 38, attack: 6, defense: 1, speed: 60, aggroRange: 130, attackRange: 40, attackCooldownMs: 1100, xpReward: 26, coins: [3, 7], respawnMs: 10000 },
  3: { maxHp: 75, attack: 11, defense: 3, speed: 68, aggroRange: 150, attackRange: 42, attackCooldownMs: 1150, xpReward: 55, coins: [7, 15], respawnMs: 15000 },
  4: { maxHp: 150, attack: 17, defense: 5, speed: 74, aggroRange: 170, attackRange: 44, attackCooldownMs: 1100, xpReward: 120, coins: [16, 32], respawnMs: 25000 },
  5: { maxHp: 300, attack: 26, defense: 8, speed: 80, aggroRange: 200, attackRange: 48, attackCooldownMs: 1000, xpReward: 260, coins: [35, 70], respawnMs: 45000 },
};
/** Atributos históricos preservados (continuidade dos testes). */
const LEGACY_STATS = {
  morcego: { maxHp: 14, attack: 6, defense: 0, speed: 120, aggroRange: 150, attackRange: 40, attackCooldownMs: 900, xpReward: 18, coins: [2, 5], respawnMs: 10000 },
  esqueleto: { maxHp: 45, attack: 12, defense: 2, speed: 55, aggroRange: 130, attackRange: 42, attackCooldownMs: 1300, xpReward: 40, coins: [5, 12], respawnMs: 15000 },
};
const UNDEAD = new Set(["esqueleto", "esqueleto_arqueiro", "zumbi", "fantasma", "lich"]);
const BEASTS = new Set(["lobo", "lobo_gelo", "lobo_alfa", "javali", "urso", "urso_polar", "raposa", "raposa_artica", "cabra_brava", "serpente", "cobra_deserto", "jacare", "rato_gigante", "aranha", "aranha_rainha", "escorpiao", "escorpiao_rei", "besouro_deserto", "besouro_cristal", "caranguejo", "tartaruga_mordedora", "verme_pedra"]);
const CONSTRUCTS = new Set(["golem_pedra", "cristal_vivo", "elemental_lava", "elemental_fogo", "treant", "cacto_vivo", "boneco_neve", "planta_carnivora"]);

function monsterDrops(a) {
  const drops = [];
  if (a.id.startsWith("slime")) {
    drops.push({ itemId: "gosma-de-slime", chance: 1.0, minQty: 1, maxQty: 2 });
    drops.push({ itemId: "pocao-pequena", chance: 0.2, minQty: 1, maxQty: 1 });
  } else if (UNDEAD.has(a.id)) {
    drops.push({ itemId: "osso", chance: 0.7, minQty: 1, maxQty: 2 });
  } else if (CONSTRUCTS.has(a.id)) {
    drops.push({ itemId: "cristal", chance: 0.5, minQty: 1, maxQty: 1 });
  } else if (a.voador) {
    drops.push({ itemId: "pena", chance: 0.6, minQty: 1, maxQty: 2 });
  } else if (BEASTS.has(a.id)) {
    drops.push({ itemId: "couro", chance: 0.5, minQty: 1, maxQty: 1 });
  } else {
    drops.push({ itemId: "erva", chance: 0.3, minQty: 1, maxQty: 1 });
  }
  if ((a.tier ?? 1) >= 4) drops.push({ itemId: "gema_vermelha", chance: 0.25, minQty: 1, maxQty: 1 });
  if ((a.tier ?? 1) >= 5) drops.push({ itemId: "gema_azul", chance: 0.25, minQty: 1, maxQty: 1 });
  if (!drops.some((d) => d.itemId === "pocao-pequena"))
    drops.push({ itemId: "pocao-pequena", chance: 0.1, minQty: 1, maxQty: 1 });
  return drops;
}

function genMonsters() {
  const manifest = readJson(path.join(root, "assets/monsters/manifest.json"));
  const monsters = [];
  for (const a of manifest.assets) {
    if (a.tipo !== "monstro") continue;
    const tier = a.tier ?? 1;
    const stats = { ...(LEGACY_STATS[a.id] ?? TIER_STATS[tier]) };
    if (a.voador && !LEGACY_STATS[a.id]) stats.speed += 40;
    monsters.push({
      id: a.id,
      name: a.nome,
      sprite: a.id,
      level: 2 * tier - 1,
      ...stats,
      drops: monsterDrops(a),
    });
  }
  monsters.sort((x, y) => x.id.localeCompare(y.id));
  return { version: 2, monsters };
}

// ---------------------------------------------------------------------------
// PETS — raridade pelo tier; chocáveis e evoluções entre espécies reais
// ---------------------------------------------------------------------------
const RARITY_BY_TIER = { 1: "comum", 2: "raro", 3: "epico", 4: "lendario", 5: "lendario" };
const RARITY_STATS = {
  comum: { attack: 2, defense: 1, speed: 165, passiveValue: 2 },
  raro: { attack: 3, defense: 2, speed: 170, passiveValue: 3 },
  epico: { attack: 4, defense: 3, speed: 175, passiveValue: 5 },
  lendario: { attack: 6, defense: 4, speed: 180, passiveValue: 8 },
};
const PASSIVE_TYPES = ["attack_bonus", "defense_bonus", "max_hp_bonus"];
const EVOLUTIONS = {
  pet_cachorro: { atLevel: 5, toSpecies: "pet_lobinho" },
  pet_gato: { atLevel: 5, toSpecies: "pet_tigrinho" },
  pet_papagaio: { atLevel: 6, toSpecies: "pet_coruja" },
};
const HATCHABLE_ORDER = ["pet_cachorro", "pet_gato", "pet_papagaio"];

function genPets() {
  const manifest = readJson(path.join(root, "assets/monsters/manifest.json"));
  const byId = new Map();
  for (const a of manifest.assets) {
    if (a.tipo !== "pet") continue;
    const rarity = RARITY_BY_TIER[a.tier ?? 1];
    const st = RARITY_STATS[rarity];
    const passiveType = PASSIVE_TYPES[byId.size % PASSIVE_TYPES.length];
    const def = {
      id: a.id,
      name: a.nome.replace(/^Pet /, ""),
      sprite: a.id,
      rarity,
      baseStats: { attack: st.attack, defense: st.defense, speed: st.speed },
      passive: {
        type: passiveType,
        value: passiveType === "max_hp_bonus" ? st.passiveValue * 5 : st.passiveValue,
      },
    };
    if (EVOLUTIONS[a.id]) def.evolution = EVOLUTIONS[a.id];
    if (HATCHABLE_ORDER.includes(a.id)) def.hatchable = true;
    byId.set(a.id, def);
  }
  // Chocáveis primeiro (na ordem histórica dos pesos do sorteio).
  const pets = [
    ...HATCHABLE_ORDER.map((id) => byId.get(id)),
    ...[...byId.values()].filter((p) => !HATCHABLE_ORDER.includes(p.id)),
  ];
  return { version: 2, pets };
}

// ---------------------------------------------------------------------------
// ITENS — Pacote 05 por cima do catálogo existente
// ---------------------------------------------------------------------------
const SLOT_MAP = {
  "items/armas": ["weapon", "weapon"],
  "items/armaduras": ["armor", "armor"],
  "items/capacetes": ["helmet", "helmet"],
  "items/escudos": ["shield", "shield"],
  "items/botas": ["boots", "boots"],
  "items/capas": ["cape", "cape"],
  "items/colares": ["necklace", "necklace"],
  "items/aneis": ["ring", "ring"],
  "items/brincos": ["brinco", "brinco"],
  "items/pulseiras": ["pulseira", "pulseira"],
};
function equipBonuses(slot, tier) {
  switch (slot) {
    case "weapon": return { attack: 3 * tier + 2 };
    case "armor": return { defense: 2 * tier, maxHp: 5 * tier };
    case "helmet": return { defense: tier + 1 };
    case "shield": return { defense: 2 * tier + 1 };
    case "boots": return { defense: tier };
    case "cape": return { defense: tier, maxHp: 3 * tier };
    case "necklace": return { attack: tier, maxHp: 2 * tier };
    case "ring": return { attack: 2 * tier };
    case "brinco": return { attack: tier, maxHp: 2 * tier };
    case "pulseira": return { defense: tier, maxHp: 2 * tier };
    default: return {};
  }
}
const POTION_HEALS = { pocao_vida: 40, pocao_maior: 100 };
const FOOD_HEALS = { pao: 10, maca: 8, queijo: 15, carne: 25, bolo: 20 };
const MATERIAL_PRICES = {
  lingote_ferro: 25, lingote_ouro: 60, madeira: 3, couro: 8, erva: 4,
  cristal: 40, gema_vermelha: 80, gema_azul: 80, osso: 5, pena: 6,
};

function genItems(existing) {
  const manifest = readJson(path.join(root, "assets/items/manifest.json"));
  const items = [...existing];
  const have = new Set(items.map((i) => i.id));
  for (const a of manifest.assets) {
    if (have.has(a.id)) continue;
    const tier = a.tier ?? 1;
    const base = { id: a.id, name: a.nome, icon: a.id };
    if (SLOT_MAP[a.categoria]) {
      const [category, slot] = SLOT_MAP[a.categoria];
      items.push({
        ...base, category, slot, stackable: false, maxStack: 1,
        bonuses: equipBonuses(slot, tier), price: 15 * tier * tier + 10,
      });
    } else if (a.categoria === "items/pocoes") {
      items.push({
        ...base, category: "potion", stackable: true, maxStack: 10,
        ...(POTION_HEALS[a.id] ? { heal: POTION_HEALS[a.id] } : {}),
        price: POTION_HEALS[a.id] ? POTION_HEALS[a.id] : 20,
      });
    } else if (a.categoria === "items/comidas") {
      items.push({
        ...base, category: "potion", stackable: true, maxStack: 10,
        heal: FOOD_HEALS[a.id] ?? 10, price: Math.max(2, Math.round((FOOD_HEALS[a.id] ?? 10) / 2)),
      });
    } else if (a.categoria === "items/materiais") {
      items.push({
        ...base, category: "material", stackable: true, maxStack: 99,
        price: MATERIAL_PRICES[a.id] ?? 5,
      });
    } else if (a.categoria === "items/itens_pets") {
      items.push({ ...base, category: "pet", stackable: true, maxStack: 10, price: 15 });
    } else if (a.categoria === "items/diversos") {
      items.push({
        ...base,
        category: a.id === "chave_dourada" || a.id === "mapa" ? "rare" : "material",
        stackable: true, maxStack: a.id === "mapa" ? 1 : 99, price: 10,
      });
    } else {
      throw new Error(`Categoria de item desconhecida: ${a.categoria} (${a.id})`);
    }
  }
  return { version: 2, items };
}

// ---------------------------------------------------------------------------
const monsters = genMonsters();
const pets = genPets();
const existingItems = readJson(path.join(root, "server/data/items.json")).items;
const items = genItems(existingItems);

// Validação cruzada: todo drop referencia um item existente.
const itemIds = new Set(items.items.map((i) => i.id));
for (const m of monsters.monsters)
  for (const d of m.drops)
    if (!itemIds.has(d.itemId)) throw new Error(`Drop de ${m.id} referencia item inexistente: ${d.itemId}`);
// Evoluções referenciam espécies existentes.
const petIds = new Set(pets.pets.map((p) => p.id));
for (const p of pets.pets)
  if (p.evolution && !petIds.has(p.evolution.toSpecies))
    throw new Error(`Evolução de ${p.id} referencia espécie inexistente: ${p.evolution.toSpecies}`);

writeJson(path.join(root, "server/data/monsters.json"), monsters);
writeJson(path.join(root, "server/data/pets.json"), pets);
writeJson(path.join(root, "server/data/items.json"), items);
console.log(
  `gen-game-configs: ${monsters.monsters.length} monstros, ${pets.pets.length} pets, ` +
    `${items.items.length} itens (${existingItems.length} mantidos + ${items.items.length - existingItems.length} do Pacote 05)`,
);
