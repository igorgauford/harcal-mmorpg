/**
 * Gerador dos MAPAS DEMO REAIS — cidade (praça), floresta e caverna
 * montados com os assets aprovados dos Pacotes 01/02/05, mais os
 * mapas de HABITAT (deserto, gelo, pântano) e o CASTELO, montados
 * com as construções de habitat e o kit modular dos Pacotes 04/05.
 *
 * Pré-requisito: `node tools/sync-assets.mjs` (gera o tileset "reais"
 * em client/public/assets/tilesets/reais/, de onde saem os ids
 * numéricos dos tiles e a lista de sólidos).
 *
 * Cada mapa é gravado em DOIS lugares com conteúdo idêntico:
 * - server/data/maps/<id>.json          (verdade do servidor)
 * - client/public/assets/maps/<id>.json (renderização do cliente)
 *
 * COLISÃO (derivada dos manifests, nunca chutada):
 * - Chão: `solidTiles` = ids sólidos do tileset real (água/lava).
 * - Decoração (Pacote 02): com `colisao`, bloqueia a LINHA DA ÂNCORA
 *   na largura da pegada (a copa/parte alta fica "atrás" via Y-sort).
 * - Construções (Pacote 05): bloqueia os `tilesColisao` do manifest
 *   (pegada inteira menos o tile da porta).
 * As células resultantes vão em `solidCells` do mapa — cliente e
 * servidor aplicam a mesma regra (shared) sem ler os manifests.
 *
 * COMPATIBILIDADE (Etapa 5 em diante): spawns, portais, ids/posições
 * de NPCs com rota e pontos de spawn de monstros dos mapas originais
 * foram MANTIDOS — só a arte, a decoração, as construções e os ids
 * de monstros/sprites mudaram. Exceção documentada (Integração 5): a
 * praça CRESCEU para o sul (50×38 -> 50×52) com o bairro novo da
 * expansão do Pacote 05; todas as coordenadas antigas são as mesmas.
 * Expansão de mundo (Mapas de Habitat): os mapas originais ganharam
 * apenas PORTAIS NOVOS nas bordas (floresta->deserto/pântano,
 * caverna->gelo, praça->castelo) com trilhas e tochas — nenhuma
 * coordenada antiga de spawn/NPC/monstro mudou.
 *
 * O gerador VALIDA no fim: posicionamentos dentro do mapa, células
 * de colisão dentro do mapa, e spawn/portais/NPCs/rotas/spawns de
 * monstros em tiles caminháveis. Erro = não grava.
 *
 * Uso: node tools/gen-maps.mjs
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const serverDir = path.join(root, "server/data/maps");
const clientDir = path.join(root, "client/public/assets/maps");
mkdirSync(serverDir, { recursive: true });
mkdirSync(clientDir, { recursive: true });

const readJson = (p) => JSON.parse(readFileSync(p, "utf8"));

// --- tileset real: nome -> id numérico, sólidos -----------------------------
const reaisManifestPath = path.join(root, "client/public/assets/tilesets/reais/manifest.json");
if (!existsSync(reaisManifestPath)) {
  throw new Error("Tileset 'reais' não encontrado — rode antes: node tools/sync-assets.mjs");
}
const reais = readJson(reaisManifestPath);
const TILE = new Map(reais.tiles.map((t) => [t.name, t.id]));
const SOLID_TILES = reais.tiles.filter((t) => t.solid).map((t) => t.id);
const tid = (name) => {
  const id = TILE.get(name);
  if (id === undefined) throw new Error(`Tile desconhecido no Pacote 01: ${name}`);
  return id;
};

// --- manifests de decoração e construções ----------------------------------
const decorManifest = readJson(path.join(root, "assets/decor/manifest.json"));
const DECOR = new Map(decorManifest.assets.map((a) => [a.id, a]));
const buildingsManifest = readJson(path.join(root, "assets/buildings/manifest.json"));
const BUILDINGS = new Map(buildingsManifest.assets.map((a) => [a.id, a]));

// ---------------------------------------------------------------------------
function makeMap(id, name, width, height, fillName) {
  const tiles = new Array(width * height).fill(tid(fillName));
  const objects = new Array(width * height).fill(-1);
  const m = {
    id, name, width, height, tileSize: 32,
    tilesetImage: "tilesets/reais/master_sheet.png",
    tileset: { name: "reais", manifest: "assets/tilesets/reais/manifest.json" },
    tiles, objects, solidTiles: [...SOLID_TILES], solidCells: [],
    decor: [], buildings: [],
    portals: [], npcs: [], zones: [], monsterSpawns: [], spawn: { x: 2, y: 2 },
  };
  const idx = (x, y) => y * width + x;
  m.set = (x, y, name2) => { if (x >= 0 && y >= 0 && x < width && y < height) tiles[idx(x, y)] = tid(name2); };
  m.rect = (x, y, w, h, name2) => { for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) m.set(i, j, name2); };
  /** Retângulo com variação determinística entre os tiles dados. */
  m.rectVar = (x, y, w, h, names) => {
    for (let j = y; j < y + h; j++)
      for (let i = x; i < x + w; i++) m.set(i, j, names[(i * 31 + j * 17) % names.length]);
  };
  m.placeDecor = (asset, x, y) => {
    if (!DECOR.has(asset)) throw new Error(`Decor desconhecido no Pacote 02: ${asset}`);
    m.decor.push({ asset, x, y });
  };
  m.placeBuilding = (asset, x, y) => {
    if (!BUILDINGS.has(asset)) throw new Error(`Construção desconhecida no Pacote 05: ${asset}`);
    m.buildings.push({ asset, x, y });
  };
  return m;
}

/** Calcula solidCells a partir dos posicionamentos + manifests. */
function bakeCollision(m) {
  const cells = new Set();
  const add = (x, y) => {
    if (x >= 0 && y >= 0 && x < m.width && y < m.height) cells.add(y * m.width + x);
  };
  for (const p of m.decor) {
    const def = DECOR.get(p.asset);
    if (!def.colisao) continue;
    const left = p.x - Math.floor(def.ancora.x / 32);
    for (let i = 0; i < def.pegada.largura; i++) add(left + i, p.y);
  }
  for (const p of m.buildings) {
    const def = BUILDINGS.get(p.asset);
    for (const [dx, dy] of def.tilesColisao ?? []) add(p.x + dx, p.y + dy);
  }
  m.solidCells = [...cells].sort((a, b) => a - b);
}

function isSolid(m, x, y) {
  if (x < 0 || y < 0 || x >= m.width || y >= m.height) return true;
  const i = y * m.width + x;
  return m.solidTiles.includes(m.tiles[i]) || m.solidCells.includes(i);
}

function validate(m) {
  const errs = [];
  const walk = (label, x, y) => { if (isSolid(m, x, y)) errs.push(`${label} em tile sólido (${x},${y})`); };
  walk("spawn", m.spawn.x, m.spawn.y);
  for (const p of m.portals) walk(`portal ${p.id}`, p.x, p.y);
  for (const n of m.npcs) {
    walk(`NPC ${n.id}`, n.x, n.y);
    for (const pt of n.route ?? []) walk(`rota de ${n.id}`, pt.x, pt.y);
  }
  for (const s of m.monsterSpawns) walk(`spawn de ${s.monsterId}`, s.x, s.y);
  for (const p of [...m.decor, ...m.buildings]) {
    if (p.x < 0 || p.y < 0 || p.x >= m.width || p.y >= m.height)
      errs.push(`posicionamento fora do mapa: ${p.asset} (${p.x},${p.y})`);
  }
  for (const c of m.solidCells) {
    if (c < 0 || c >= m.width * m.height) errs.push(`solidCell fora do mapa: ${c}`);
  }
  if (errs.length) throw new Error(`Mapa ${m.id} inválido:\n - ${errs.join("\n - ")}`);
}

function save(m) {
  bakeCollision(m);
  validate(m);
  const { set, rect, rectVar, placeDecor, placeBuilding, ...data } = m;
  const json = JSON.stringify(data, null, 1);
  writeFileSync(path.join(serverDir, `${m.id}.json`), json);
  writeFileSync(path.join(clientDir, `${m.id}.json`), json);
  console.log(
    `mapa gerado: ${m.id} (${m.width}x${m.height}) decor=${m.decor.length} ` +
      `construções=${m.buildings.length} colisões=${m.solidCells.length}`,
  );
}

const GRASS_L = ["grass_light_1", "grass_light_2", "grass_light_3"];
const GRASS_D = ["grass_dark_1", "grass_dark_2", "grass_dark_3"];
const GRASS_F = ["grass_flower_1", "grass_flower_2", "grass_flower_3"];
const PATH = ["dirt_path_1", "dirt_path_2", "dirt_path_3"];
const STONE = ["stone_1", "stone_2", "stone_3"];
const CAVE = ["cave_floor_1", "cave_floor_2", "cave_floor_3"];

// ---------------------------------------------------------------------------
// PRAÇA — a cidade demo: praça de pedra com fonte, loja, forja, igreja,
// guilda, taverna, casas, celeiro, moinho e lago com cabana de pescador.
// INTEGRAÇÃO 5: o mapa cresceu para o sul (38 -> 52 linhas) com o
// BAIRRO NOVO da expansão do Pacote 05 (banco, biblioteca, padaria,
// alfaiataria, casa de cura, quartel, torre do mago, mansão, estábulo
// e o moinho com pás giratórias nos arredores). Nada do que existia
// mudou de lugar: spawns, portais, NPCs e rotas originais intactos —
// o bairro é um ANEXO ao sul, ligado pela mesma estrada vertical.
// ---------------------------------------------------------------------------
function buildPraca() {
  const m = makeMap("praca", "Praça de Harcal", 50, 52, "grass_light_1");
  m.rectVar(0, 0, 50, 52, GRASS_L);
  m.rectVar(34, 0, 16, 12, GRASS_D); // bosque NE
  m.rectVar(0, 24, 14, 8, GRASS_F); // jardim SO
  // estradas de terra (cruz) e praça de pedra central
  m.rectVar(0, 20, 50, 1, PATH);
  m.rectVar(24, 0, 2, 52, PATH);
  m.rectVar(20, 14, 10, 10, STONE);
  m.rectVar(20, 12, 10, 1, PATH); // faixa em frente às lojas
  // lago SO com margem de areia
  m.rectVar(3, 32, 8, 4, ["sand_1", "sand_2", "sand_3"]);
  m.rect(4, 33, 6, 2, "water_1");
  m.set(4, 33, "water_2"); m.set(9, 34, "water_3");

  // construções (tile superior-esquerdo da pegada)
  m.placeBuilding("loja_mercado", 20, 9);
  m.placeBuilding("ferreiro", 26, 9);
  m.placeBuilding("igreja_templo", 6, 5);
  m.placeBuilding("guilda", 38, 6);
  m.placeBuilding("taverna", 37, 26);
  m.placeBuilding("casa_pequena", 10, 25);
  m.placeBuilding("casa_grande", 15, 27);
  m.placeBuilding("celeiro", 5, 29);
  m.placeBuilding("torre_guarda", 45, 16);
  m.placeBuilding("casa_pequena_v2", 44, 30);
  m.placeBuilding("moinho", 2, 12);
  m.placeBuilding("cabana_pescador", 12, 32);

  // fonte da praça (no terço oeste da praça: o eixo spawn<->loja,
  // ao norte, precisa ficar livre para a passagem)
  m.placeDecor("fountain_1", 21, 17);
  // estátua do herói (construção do Pacote 05) no centro-norte da
  // praça — substitui a antiga decoração "statue" mantendo a MESMA
  // pegada de colisão nas colunas 24/25 (a suíte de colisão do
  // servidor conta com esse bloqueio na subida da estrada).
  m.placeBuilding("estatua_heroi", 24, 14);
  m.placeDecor("lamp_post_lit", 20, 14);
  m.placeDecor("lamp_post_lit", 29, 14);
  m.placeDecor("lamp_post_lit", 20, 23);
  m.placeDecor("lamp_post_lit", 29, 23);
  m.placeDecor("bench", 22, 16);
  m.placeDecor("bench", 27, 16);
  // portal para a floresta: tochas e placa (o tile do portal fica livre)
  m.placeDecor("torch_lit_1", 30, 19);
  m.placeDecor("torch_lit_1", 30, 21);
  m.placeDecor("signpost", 31, 19);
  // portal do castelo: na estrada norte, tochas flanqueando
  m.placeDecor("torch_lit_1", 23, 1);
  m.placeDecor("torch_lit_1", 26, 1);
  // entorno das lojas
  m.placeDecor("market_stall", 18, 12);
  m.placeDecor("barrel", 30, 12);
  m.placeDecor("crate", 31, 12);
  m.placeDecor("well", 34, 13);
  m.placeDecor("bench", 39, 12);
  // roça do celeiro
  for (const [x, y] of [[11, 30], [12, 30], [11, 31], [12, 31]]) m.placeDecor("wheat", x, y);
  m.placeDecor("scarecrow", 13, 30);
  m.placeDecor("hay_bale", 4, 31);
  // margem do lago (o cais avança sobre a água)
  m.placeDecor("pier_start", 6, 34);
  m.placeDecor("reeds", 3, 33);
  m.placeDecor("reeds", 10, 35);
  // árvores de borda (as estradas têm saída livre nos cruzamentos;
  // no sul, também ficam livres as frentes das portas da mansão e
  // do moinho do bairro novo)
  const borderTrees = ["tree_oak", "tree_pine", "tree_blossom", "tree_oak"];
  const southGaps = new Set([24, 25, 33, 46]);
  let bi = 0;
  for (let x = 0; x < 50; x++) {
    if (x !== 24 && x !== 25) m.placeDecor(borderTrees[bi++ % 4], x, 0);
    if (!southGaps.has(x)) m.placeDecor(borderTrees[bi++ % 4], x, 51);
  }
  for (let y = 1; y < 51; y++) {
    m.placeDecor(borderTrees[bi++ % 4], 0, y);
    m.placeDecor(borderTrees[bi++ % 4], 49, y);
  }
  // árvores e flores soltas
  for (const [a, x, y] of [
    ["tree_oak", 36, 3], ["tree_pine", 42, 3], ["tree_blossom", 33, 10],
    ["tree_apple", 17, 5], ["tree_oak", 13, 17], ["tree_pine", 35, 20],
    ["flowers_red", 21, 24], ["flowers_yellow", 28, 24], ["flowers_purple", 8, 12],
    ["flowers_white", 41, 24], ["bush", 19, 6], ["bush_berry", 32, 6],
    ["grass_tuft", 22, 30], ["grass_tuft", 36, 33], ["sunflower", 9, 24],
  ]) m.placeDecor(a, x, y);

  // ---- BAIRRO NOVO (anexo sul, expansão do Pacote 05) -------------
  m.rectVar(0, 38, 50, 14, GRASS_L);
  m.rectVar(2, 49, 9, 2, GRASS_F); // canteiro SO do bairro
  m.rectVar(38, 38, 6, 2, GRASS_F); // canteiro NE do bairro
  m.rectVar(21, 45, 7, 5, STONE); // pracinha do bairro (quartel<->mansão)
  m.rectVar(24, 38, 2, 14, PATH); // a estrada vertical continua até o bairro
  m.rectVar(0, 44, 50, 1, PATH); // rua do bairro
  m.set(33, 51, "dirt_path_2"); // frente da porta da mansão
  m.set(46, 51, "dirt_path_2"); // frente da porta do moinho
  // arco da cidade sobre a estrada, na entrada do bairro (a colisão
  // do manifest é só nos pilares: a estrada passa por baixo)
  m.placeBuilding("arco_cidade", 23, 36);
  // lado norte da rua (portas na fileira y=43, de frente para a rua)
  m.placeBuilding("banco", 4, 40);
  m.placeBuilding("biblioteca", 11, 40);
  m.placeBuilding("padaria", 17, 41);
  m.placeBuilding("alfaiataria", 33, 41);
  m.placeBuilding("casa_cura", 39, 41);
  m.placeBuilding("torre_mago", 46, 39);
  // lado sul da rua
  m.placeBuilding("quartel", 6, 46);
  m.placeBuilding("estabulo", 14, 47);
  m.placeBuilding("mansao", 30, 46);
  m.placeBuilding("moinho", 45, 46); // o segundo moinho, nos arredores
  // detalhes do bairro
  m.placeDecor("lamp_post_lit", 10, 45);
  m.placeDecor("lamp_post_lit", 40, 45);
  m.placeDecor("bench", 24, 47);
  m.placeDecor("tree_oak", 1, 46);
  m.placeDecor("tree_pine", 48, 50);
  m.placeDecor("flowers_red", 2, 39);
  m.placeDecor("flowers_yellow", 44, 38);

  m.spawn = { x: 25, y: 20 };
  m.zones.push({ id: "praca", name: "Praça", type: "city", x: 20, y: 14, width: 10, height: 10 });
  m.zones.push({ id: "bairro-novo", name: "Bairro Novo", type: "city", x: 0, y: 38, width: 50, height: 14 });
  m.portals.push({ id: "praca-floresta", x: 30, y: 20, targetMap: "floresta", targetX: 2, targetY: 20 });
  m.portals.push({ id: "praca-castelo", x: 24, y: 1, targetMap: "castelo", targetX: 27, targetY: 30 });
  m.npcs.push(
    { id: "mercador-praca", name: "Tomás, o Mercador", x: 23, y: 13, sprite: "npc_merchant",
      dialogue: ["Olá, viajante! Bem-vindo à Praça de Harcal.", "Na minha loja você encontra poções, equipamentos e até ovos misteriosos."] },
    { id: "ferreiro-praca", name: "Bento, o Ferreiro", x: 27, y: 13, sprite: "npc_blacksmith",
      dialogue: ["Precisa de uma lâmina nova? A forja está a todo vapor."] },
    { id: "guarda-praca", name: "Guarda Rui", x: 24, y: 19, sprite: "npc_guard",
      dialogue: ["A floresta fica a leste, pelo caminho de terra.", "Cuidado: há uma área de monstros demarcada por lá."] },
    { id: "anciao-praca", name: "Ancião Orun", x: 26, y: 17, sprite: "npc_elder",
      dialogue: ["Há gerações esta fonte marca o coração de Harcal.", "Dizem que um lich dorme no fundo da caverna ao norte da floresta..."] },
    { id: "sacerdote-praca", name: "Padre Anselmo", x: 8, y: 11, sprite: "npc_priest",
      dialogue: ["Que a luz guie seus passos, viajante."] },
    { id: "taverneira-praca", name: "Marta, a Taverneira", x: 39, y: 31, sprite: "npc_innkeeper",
      dialogue: ["Entre, entre! A taverna tem cama quente e bolo fresco."] },
    { id: "fazendeiro-praca", name: "Otávio, o Fazendeiro", x: 7, y: 32, sprite: "npc_farmer",
      dialogue: ["O trigo deste ano está uma beleza, não está?"] },
    { id: "pescador-praca", name: "Nilo, o Pescador", x: 11, y: 34, sprite: "npc_fisher",
      dialogue: ["Hoje o lago está para peixe. Sente-se e descanse."] },
    // NPCs do bairro novo (expansão do Pacote 05), cada um no seu posto
    { id: "padeira-bairro", name: "Helena, a Padeira", x: 19, y: 44, sprite: "npc_baker",
      dialogue: ["Pão quentinho saindo do forno!", "Experimente o bolo — receita da minha avó."] },
    { id: "curandeira-bairro", name: "Irmã Clara, a Curandeira", x: 41, y: 44, sprite: "npc_priest",
      dialogue: ["A casa de cura está aberta a todos.", "Ervas e descanso curam quase tudo."] },
    { id: "capita-bairro", name: "Capitã Vera", x: 8, y: 50, sprite: "npc_captain",
      dialogue: ["O quartel mantém o bairro seguro.", "Treino todos os dias ao amanhecer. Junte-se se quiser."] },
    { id: "mago-bairro", name: "Teodoro, o Mago", x: 47, y: 44, sprite: "hero_mage",
      dialogue: ["Da minha torre vejo até a caverna.", "Cuidado com o lich que o ancião menciona... ele é real."] },
  );
  return m;
}

// ---------------------------------------------------------------------------
// FLORESTA — clareira inicial segura, trilha ao norte para a caverna e
// o Coração da Mata (área de monstros) a leste.
// ---------------------------------------------------------------------------
function buildFloresta() {
  const m = makeMap("floresta", "Floresta Sombria", 60, 45, "grass_dark_1");
  m.rectVar(0, 0, 60, 45, GRASS_D);
  m.rectVar(6, 6, 16, 18, GRASS_L); // clareira
  m.rectVar(36, 2, 20, 16, GRASS_L); // clareira do Coração da Mata
  // trilhas de terra
  m.rectVar(1, 20, 20, 1, PATH); // oeste -> clareira
  m.rectVar(29, 2, 1, 20, PATH); // sul -> portal da caverna
  m.rectVar(21, 10, 24, 1, PATH); // clareira -> Coração da Mata
  m.rectVar(21, 20, 25, 1, PATH); // estrada leste -> descida do deserto
  m.rectVar(45, 20, 1, 24, PATH); // sul -> portal do deserto
  m.rectVar(1, 32, 12, 1, PATH); // oeste -> portal do pântano
  // círculo de pedras do portal da caverna
  m.rectVar(28, 1, 3, 3, STONE);
  m.placeDecor("rock_rune", 27, 1);
  m.placeDecor("rock_rune", 31, 1);
  m.placeDecor("torch_lit_1", 28, 3);
  m.placeDecor("torch_lit_1", 30, 3);
  // portal de volta: placa e tocha (tile do portal livre)
  m.placeDecor("signpost", 2, 19);
  m.placeDecor("torch_lit_1", 1, 21);
  // portal do deserto (sul): tochas flanqueando (tile do portal livre)
  m.placeDecor("torch_lit_1", 44, 43);
  m.placeDecor("torch_lit_1", 46, 43);
  m.placeDecor("signpost", 44, 42);
  // portal do pântano (oeste): tochas flanqueando (tile do portal livre)
  m.placeDecor("torch_lit_1", 3, 31);
  m.placeDecor("torch_lit_1", 1, 33);

  // mata fechada: árvores fora de clareiras/trilhas/spawns (determinístico)
  const clear = (x, y) =>
    (x >= 5 && x <= 23 && y >= 5 && y <= 25) || // clareira + rota + slime
    (x >= 26 && x <= 32 && y <= 5) || // círculo de pedras do portal (chegada da caverna)
    (x >= 35 && x <= 57 && y >= 1 && y <= 19) || // Coração da Mata (spawns)
    y === 20 || x === 29 || (y === 10 && x >= 21 && x <= 45) || // trilhas
    (x >= 48 && x <= 52 && y >= 30 && y <= 34) || // lobos
    (x >= 16 && x <= 20 && y >= 34 && y <= 38) || // aranhas
    (x >= 38 && x <= 42 && y >= 22 && y <= 26) || // goblins
    (x === 45 && y >= 19) || // trilha do deserto (portal ao sul)
    (x >= 43 && x <= 47 && y >= 41) || // clareira do portal do deserto
    (y === 32 && x >= 1 && x <= 13); // trilha do pântano (portal a oeste)
  const trees = ["tree_oak", "tree_pine", "tree_dead", "tree_oak", "tree_autumn"];
  for (let y = 1; y < 44; y++)
    for (let x = 1; x < 59; x++) {
      if (clear(x, y)) continue;
      if ((x * 13 + y * 29) % 3 === 0) m.placeDecor(trees[(x + y) % trees.length], x, y);
      else if ((x * 7 + y * 11) % 13 === 0) m.placeDecor("bush", x, y);
      else if ((x * 5 + y * 3) % 17 === 0) m.placeDecor("mushrooms", x, y);
    }
  // borda de árvores (portal oeste fica livre)
  let bi = 0;
  for (let x = 0; x < 60; x++) { m.placeDecor(trees[bi++ % 3], x, 0); m.placeDecor(trees[bi++ % 3], x, 44); }
  for (let y = 1; y < 44; y++) {
    if (y !== 20) m.placeDecor(trees[bi++ % 3], 0, y);
    m.placeDecor(trees[bi++ % 3], 59, y);
  }
  // detalhes da clareira e da mata
  for (const [a, x, y] of [
    ["flowers_red", 8, 8], ["flowers_yellow", 18, 14], ["flowers_purple", 12, 22],
    ["grass_tuft", 14, 12], ["grass_tuft", 40, 8], ["log_fallen", 24, 30],
    ["tree_stump", 26, 28], ["rock_large", 33, 32], ["boulder", 8, 40],
    ["fern", 44, 36], ["fern", 20, 32], ["mushroom_giant", 52, 40],
  ]) m.placeDecor(a, x, y);

  m.spawn = { x: 10, y: 20 };
  m.zones.push(
    { id: "floresta", name: "Floresta Sombria", type: "forest", x: 1, y: 1, width: 58, height: 43 },
    { id: "area-monstros-floresta", name: "Coração da Mata (área de monstros)", type: "monster_area", x: 38, y: 4, width: 16, height: 12 },
  );
  m.portals.push(
    { id: "floresta-praca", x: 1, y: 20, targetMap: "praca", targetX: 29, targetY: 20 },
    { id: "floresta-caverna", x: 29, y: 2, targetMap: "caverna", targetX: 20, targetY: 26 },
    { id: "floresta-deserto", x: 45, y: 43, targetMap: "deserto", targetX: 24, targetY: 2 },
    { id: "floresta-pantano", x: 1, y: 32, targetMap: "pantano", targetX: 43, targetY: 17 },
  );
  m.npcs.push({
    id: "viajante-floresta", name: "Lia, a Viajante", x: 10, y: 10, sprite: "hero_archer",
    dialogue: ["Eu patrulho esta clareira todos os dias.", "A caverna fica ao norte — o círculo de pedras na trilha leva até lá."],
    route: [{ x: 10, y: 10 }, { x: 16, y: 10 }, { x: 16, y: 16 }, { x: 10, y: 16 }],
    speed: 60,
  });
  m.monsterSpawns.push(
    { monsterId: "slime_verde", x: 46, y: 10, radius: 5, count: 3 },
    { monsterId: "slime_verde", x: 12, y: 20, radius: 2, count: 1 },
    { monsterId: "morcego", x: 46, y: 14, radius: 5, count: 2 },
    { monsterId: "goblin", x: 40, y: 24, radius: 4, count: 2 },
    { monsterId: "lobo", x: 50, y: 32, radius: 4, count: 2 },
    { monsterId: "aranha", x: 18, y: 36, radius: 4, count: 2 },
  );
  return m;
}

// ---------------------------------------------------------------------------
// CAVERNA — câmara de cristais ao nordeste, lago de lava ao sudeste e
// os mortos-vivos de sempre guardando o fundo.
// ---------------------------------------------------------------------------
function buildCaverna() {
  const m = makeMap("caverna", "Caverna de Cristal", 40, 30, "cave_floor_1");
  m.rectVar(0, 0, 40, 30, CAVE);
  m.rectVar(26, 2, 12, 11, ["crystal_1", "crystal_2", "crystal_3", "cave_floor_1"]); // câmara de cristal
  m.rectVar(12, 4, 10, 8, STONE); // salão de pedra oeste
  // lago de lava SE com margem de pedra
  m.rectVar(29, 21, 9, 7, STONE);
  m.rectVar(30, 22, 7, 5, ["lava_1", "lava_2", "lava_3"]);
  m.set(30, 22, "stone_over_lava_nw"); m.set(36, 22, "stone_over_lava_ne");
  m.set(30, 26, "stone_over_lava_sw"); m.set(36, 26, "stone_over_lava_se");

  // paredes: rochas e estalagmites nas bordas (portal/chegada livres)
  const walls = ["rock_large", "stalagmite_large", "boulder", "stalagmite_small"];
  let wi = 0;
  for (let x = 0; x < 40; x++) { m.placeDecor(walls[wi++ % 4], x, 0); if (x !== 20) m.placeDecor(walls[wi++ % 4], x, 29); }
  for (let y = 1; y < 29; y++) { m.placeDecor(walls[wi++ % 4], 0, y); m.placeDecor(walls[wi++ % 4], 39, y); }
  // formações internas
  for (const [a, x, y] of [
    ["crystal_cluster", 28, 4], ["crystal_cluster", 35, 5], ["crystal_cluster", 31, 10],
    ["crystal_lamp", 20, 23], ["crystal_lamp", 18, 27],
    ["crystal_lamp", 12, 7], // marco da saída gelada (portal do gelo)
    ["stalagmite_large", 14, 14], ["stalagmite_small", 16, 18], ["stalagmite_large", 8, 20],
    ["rock_crystal", 33, 12], ["rock_large", 24, 16], ["boulder", 6, 8],
    ["glow_mushrooms_1", 12, 26], ["glow_mushrooms_1", 26, 27], ["glow_mushrooms_1", 4, 16],
    ["bone_pile", 30, 14], ["bone_pile", 23, 24],
  ]) m.placeDecor(a, x, y);

  m.spawn = { x: 20, y: 25 };
  m.zones.push(
    { id: "caverna", name: "Caverna Ecoante", type: "cave", x: 1, y: 1, width: 38, height: 28 },
    { id: "area-monstros-caverna", name: "Fundo da Caverna (área de monstros)", type: "monster_area", x: 26, y: 3, width: 11, height: 10 },
  );
  m.portals.push({ id: "caverna-floresta", x: 20, y: 28, targetMap: "floresta", targetX: 29, targetY: 3 });
  m.portals.push({ id: "caverna-gelo", x: 13, y: 7, targetMap: "gelo", targetX: 22, targetY: 32 });
  m.monsterSpawns.push(
    { monsterId: "esqueleto", x: 31, y: 8, radius: 4, count: 2 },
    { monsterId: "esqueleto", x: 22, y: 25, radius: 2, count: 1 },
    { monsterId: "morcego", x: 10, y: 8, radius: 4, count: 2 },
    { monsterId: "cristal_vivo", x: 33, y: 6, radius: 3, count: 2 },
    { monsterId: "imp_demonio", x: 27, y: 20, radius: 3, count: 2 },
  );
  return m;
}

// ---------------------------------------------------------------------------
// DESERTO — oásis de palmeiras a oeste, casa de adobe e tenda nômade a
// leste e as Ruínas do Escorpião Rei ao nordeste (mini-chefe de zona).
// Portal ao norte, de volta para a floresta.
// ---------------------------------------------------------------------------
function buildDeserto() {
  const SAND = ["sand_1", "sand_2", "sand_3"];
  const m = makeMap("deserto", "Deserto de Areia Quente", 50, 38, "sand_1");
  m.rectVar(0, 0, 50, 38, SAND);
  // trilhas de terra: portal -> centro -> oásis / casa / tenda
  m.rectVar(24, 2, 1, 23, PATH);
  m.rectVar(11, 14, 31, 1, PATH);
  m.rectVar(24, 10, 14, 1, PATH);
  m.rectVar(41, 15, 1, 11, PATH);
  // oásis a oeste: água com palmeiras e juncos nas margens
  m.rect(4, 11, 7, 5, "water_1");
  m.set(5, 12, "water_2"); m.set(9, 14, "water_3"); m.set(6, 15, "water_2");
  m.placeDecor("palm_straight", 3, 10);
  m.placeDecor("palm_leaning", 11, 10);
  m.placeDecor("palm_coconut", 3, 16);
  m.placeDecor("palm_small", 11, 16);
  m.placeDecor("reeds", 4, 10);
  m.placeDecor("reeds", 10, 16);
  m.placeDecor("lily_pad", 6, 12);
  m.placeDecor("lily_pad", 8, 14);
  // casa de adobe e tenda nômade (portas de frente para as trilhas)
  m.placeBuilding("casa_deserto", 36, 7);
  m.placeBuilding("tenda_nomade", 40, 22);
  m.placeDecor("tent", 44, 23);
  m.placeDecor("campfire_1", 39, 26);
  m.placeDecor("coconuts_ground", 5, 17);
  // ruínas do Escorpião Rei (nordeste): piso de pedra, obelisco e runa
  m.rectVar(41, 3, 7, 5, STONE);
  m.placeDecor("obelisk", 45, 4);
  m.placeDecor("rock_rune", 42, 3);
  m.placeDecor("rock_large", 47, 10);
  // campo de cactos e pedras ao sul (determinístico; fora das
  // trilhas, das construções e dos pontos de spawn de monstros)
  for (let y = 20; y < 37; y++)
    for (let x = 1; x < 49; x++) {
      if (x === 24 || x === 41) continue; // trilhas
      if (x >= 39 && x <= 45 && y >= 21 && y <= 27) continue; // tenda + NPC
      if ((x * 29 + y * 17) % 11 === 0) m.placeDecor("cactus", x, y);
      else if ((x * 5 + y * 13) % 19 === 0) m.placeDecor("rock_sand", x, y);
      else if ((x * 7 + y * 3) % 23 === 0) m.placeDecor("shells_starfish", x, y);
    }
  m.placeDecor("cactus", 16, 6);
  m.placeDecor("rock_sand", 33, 4);
  m.placeDecor("cactus", 30, 18);
  // borda de pedras e cactos (a coluna do portal, ao norte, fica aberta)
  const edge = ["rock_sand", "cactus", "rock_small", "rocks_cluster"];
  let ei = 0;
  for (let x = 0; x < 50; x++) {
    if (x !== 24) m.placeDecor(edge[ei++ % 4], x, 0);
    m.placeDecor(edge[ei++ % 4], x, 37);
  }
  for (let y = 1; y < 37; y++) {
    m.placeDecor(edge[ei++ % 4], 0, y);
    m.placeDecor(edge[ei++ % 4], 49, y);
  }
  // tochas do portal norte (o tile do portal fica livre)
  m.placeDecor("torch_lit_1", 23, 1);
  m.placeDecor("torch_lit_1", 25, 1);

  m.spawn = { x: 24, y: 3 };
  m.zones.push(
    { id: "deserto", name: "Deserto de Areia Quente", type: "desert", x: 1, y: 1, width: 48, height: 36 },
    { id: "oasis", name: "Oásis das Palmeiras", type: "oasis", x: 3, y: 10, width: 10, height: 8 },
    { id: "area-monstros-deserto", name: "Ruínas do Escorpião Rei (área de monstros)", type: "monster_area", x: 40, y: 2, width: 9, height: 7 },
  );
  m.portals.push({ id: "deserto-floresta", x: 24, y: 1, targetMap: "floresta", targetX: 45, targetY: 42 });
  m.npcs.push({
    id: "nomade-deserto", name: "Zaid, o Nômade", x: 39, y: 25, sprite: "hero_archer",
    dialogue: [
      "O oásis é o único lugar seguro entre as dunas.",
      "Nas ruínas ao nordeste dorme o Escorpião Rei. Não o acorde despreparado.",
    ],
  });
  m.monsterSpawns.push(
    { monsterId: "escorpiao_rei", x: 44, y: 6, radius: 3, count: 1 },
    { monsterId: "escorpiao", x: 30, y: 28, radius: 4, count: 3 },
    { monsterId: "cobra_deserto", x: 15, y: 27, radius: 4, count: 3 },
    { monsterId: "besouro_deserto", x: 20, y: 32, radius: 4, count: 3 },
    { monsterId: "cacto_vivo", x: 34, y: 20, radius: 4, count: 2 },
    { monsterId: "abutre", x: 12, y: 6, radius: 5, count: 2 },
  );
  return m;
}

// ---------------------------------------------------------------------------
// GELO — planície nevada com pinheiros de neve, casa_neve a oeste, o
// Lago Congelado a leste e o Território do Urso Polar ao nordeste
// (mini-chefe). Portal ao sul, de volta para a caverna.
// ---------------------------------------------------------------------------
function buildGelo() {
  const SNOW = ["snow_1", "snow_2", "snow_3"];
  const ICE = ["ice_1", "ice_2", "ice_3"];
  const m = makeMap("gelo", "Planície Gelada", 45, 35, "snow_1");
  m.rectVar(0, 0, 45, 35, SNOW);
  // lago congelado (leste): gelo caminhável com borda de transição
  m.rectVar(27, 17, 13, 10, ICE);
  for (let x = 27; x < 40; x++) { m.set(x, 17, "snow_over_ice_n"); m.set(x, 26, "snow_over_ice_s"); }
  for (let y = 17; y < 27; y++) { m.set(27, y, "snow_over_ice_w"); m.set(39, y, "snow_over_ice_e"); }
  m.set(27, 17, "snow_over_ice_nw"); m.set(39, 17, "snow_over_ice_ne");
  m.set(27, 26, "snow_over_ice_sw"); m.set(39, 26, "snow_over_ice_se");
  // trilhas de gelo batido: portal -> casa / lago
  m.rectVar(22, 9, 1, 23, ICE);
  m.rectVar(8, 8, 15, 1, ICE);
  // casa de neve (porta de frente para a trilha)
  m.placeBuilding("casa_neve", 7, 5);
  m.placeDecor("campfire_1", 11, 9);
  // pinheiros nevados e rochas de neve (determinístico; fora das
  // trilhas, do lago, da casa, do portal e dos pontos de spawn)
  const clear = (x, y) =>
    (x >= 26 && x <= 40 && y >= 16 && y <= 27) || // lago congelado
    x === 22 || y === 8 || // trilhas
    (x >= 6 && x <= 10 && y >= 4 && y <= 8) || // casa_neve
    (x >= 20 && x <= 24 && y >= 30) || // portal sul
    (x >= 36 && x <= 40 && y >= 4 && y <= 8) || // urso polar
    (x >= 24 && x <= 26 && y >= 20 && y <= 22); // pescador do gelo
  for (let y = 2; y <= 32; y++)
    for (let x = 2; x <= 42; x++) {
      if (clear(x, y)) continue;
      // hash NÃO linear (fórmulas lineares viram faixas diagonais)
      if ((x * 31 + y * 57 + x * y * 13) % 8 === 0) m.placeDecor("tree_pine_snow", x, y);
      else if ((x * 11 + y * 23 + x * y * 3) % 13 === 0) m.placeDecor("rock_snow", x, y);
    }
  // borda de pinheiros nevados (a coluna do portal, ao sul, fica aberta)
  for (let x = 0; x < 45; x++) {
    m.placeDecor("tree_pine_snow", x, 0);
    if (![21, 22, 23].includes(x)) m.placeDecor("tree_pine_snow", x, 34);
  }
  for (let y = 1; y < 34; y++) {
    m.placeDecor("tree_pine_snow", 0, y);
    m.placeDecor("tree_pine_snow", 44, y);
  }
  // tochas do portal sul (o tile do portal fica livre)
  m.placeDecor("torch_lit_1", 21, 33);
  m.placeDecor("torch_lit_1", 23, 33);

  m.spawn = { x: 22, y: 31 };
  m.zones.push(
    { id: "gelo", name: "Planície Gelada", type: "snow", x: 1, y: 1, width: 43, height: 33 },
    { id: "lago-congelado", name: "Lago Congelado", type: "ice", x: 27, y: 17, width: 13, height: 10 },
    { id: "area-monstros-gelo", name: "Território do Urso Polar (área de monstros)", type: "monster_area", x: 34, y: 3, width: 10, height: 10 },
  );
  m.portals.push({ id: "gelo-caverna", x: 22, y: 33, targetMap: "caverna", targetX: 14, targetY: 7 });
  m.npcs.push({
    id: "pescador-gelo", name: "Bóris, o Pescador do Gelo", x: 25, y: 21, sprite: "npc_fisher",
    dialogue: [
      "Pesco pelo gelo há vinte invernos. O truque é a paciência.",
      "Só não chegue perto do urso polar ao nordeste — ele não divide o território.",
    ],
  });
  m.monsterSpawns.push(
    { monsterId: "urso_polar", x: 38, y: 6, radius: 3, count: 1 },
    { monsterId: "lobo_gelo", x: 14, y: 16, radius: 4, count: 3 },
    { monsterId: "raposa_artica", x: 10, y: 24, radius: 4, count: 2 },
    { monsterId: "boneco_neve", x: 31, y: 10, radius: 3, count: 2 },
    { monsterId: "pinguim_bravo", x: 30, y: 24, radius: 3, count: 3 },
    { monsterId: "coruja_neve", x: 17, y: 5, radius: 4, count: 2 },
  );
  return m;
}

// ---------------------------------------------------------------------------
// PÂNTANO — lagoas escuras, um riacho com travessia de terra, a
// palafita da erveira e o Coração do Brejo ao sul. Portal a leste,
// de volta para a floresta.
// ---------------------------------------------------------------------------
function buildPantano() {
  const SWAMP = ["swamp_1", "swamp_2", "swamp_3"];
  const m = makeMap("pantano", "Pântano Sombrio", 46, 34, "swamp_1");
  m.rectVar(0, 0, 46, 34, SWAMP);
  // lagoas (água é sólida: são obstáculos, não atalhos)
  m.rect(2, 3, 12, 6, "water_1");
  m.set(4, 4, "water_2"); m.set(7, 5, "water_2"); m.set(10, 7, "water_3");
  m.rect(28, 24, 14, 7, "water_1");
  m.set(30, 26, "water_3"); m.set(38, 29, "water_2");
  // riacho central em dois trechos — a travessia de terra fica em y=16..18
  m.rect(20, 12, 3, 4, "water_1");
  m.rect(20, 19, 3, 4, "water_1");
  m.set(21, 13, "water_2"); m.set(21, 20, "water_3");
  // trilhas: portal (leste) -> travessia -> palafita
  m.rectVar(22, 17, 23, 1, PATH);
  m.rectVar(22, 8, 1, 9, PATH);
  // palafita da erveira (porta de frente para a trilha)
  m.placeBuilding("palafita", 21, 5);
  // vegetação do brejo (hash não linear; fora de lagoas, riacho,
  // trilhas, palafita, portal e pontos de spawn)
  const clear = (x, y) =>
    (x >= 1 && x <= 14 && y >= 2 && y <= 9) || // lagoa NW
    (x >= 27 && x <= 42 && y >= 23 && y <= 31) || // lagoa SE
    (x >= 19 && x <= 23 && y >= 11 && y <= 23) || // riacho + travessia
    y === 17 || x === 22 || // trilhas
    (x >= 20 && x <= 25 && y >= 4 && y <= 10) || // palafita + erveira
    (x >= 41 && x <= 44 && y >= 15 && y <= 19); // portal leste
  for (let y = 2; y <= 31; y++)
    for (let x = 2; x <= 43; x++) {
      if (clear(x, y)) continue;
      if ((x * 31 + y * 57 + x * y * 13) % 8 === 0)
        m.placeDecor((x + y) % 2 === 0 ? "tree_willow" : "tree_dead", x, y);
      else if ((x * 11 + y * 23 + x * y * 3) % 29 === 0) m.placeDecor("mushroom_giant", x, y);
      else if ((x * 13 + y * 29 + x * y * 7) % 17 === 0) m.placeDecor("bush_large", x, y);
      else if ((x * 7 + y * 41 + x * y * 5) % 9 === 0) m.placeDecor("glow_mushrooms_1", x, y);
    }
  // detalhes das margens: vitórias-régias, juncos e cogumelos brilhantes
  for (const [a, x, y] of [
    ["lily_pad", 5, 5], ["lily_pad", 9, 6], ["lily_pad", 12, 4],
    ["lily_pad", 31, 26], ["lily_pad", 37, 28],
    ["reeds", 14, 8], ["reeds", 27, 25], ["reeds", 34, 23], ["reeds", 19, 17],
    ["glow_mushrooms_1", 19, 14], ["glow_mushrooms_1", 24, 20],
    ["glow_mushrooms_2", 15, 18], ["fern", 26, 10], ["fern", 8, 21],
  ]) m.placeDecor(a, x, y);
  // borda de salgueiros e árvores mortas (portal a leste é interno)
  const edge = ["tree_willow", "tree_dead", "tree_willow", "bush_large"];
  let ei = 0;
  for (let x = 0; x < 46; x++) {
    m.placeDecor(edge[ei++ % 4], x, 0);
    m.placeDecor(edge[ei++ % 4], x, 33);
  }
  for (let y = 1; y < 33; y++) {
    m.placeDecor(edge[ei++ % 4], 0, y);
    // a leste, a moldura do portal (y=16..18) fica livre: o salgueiro
    // de 3 tiles de largura bloquearia o tile do portal em (44,17)
    if (y < 16 || y > 18) m.placeDecor(edge[ei++ % 4], 45, y);
  }
  // tochas do portal leste (o tile do portal fica livre)
  m.placeDecor("torch_lit_1", 44, 16);
  m.placeDecor("torch_lit_1", 44, 18);

  m.spawn = { x: 42, y: 17 };
  m.zones.push(
    { id: "pantano", name: "Pântano Sombrio", type: "swamp", x: 1, y: 1, width: 44, height: 32 },
    { id: "area-monstros-pantano", name: "Coração do Brejo (área de monstros)", type: "monster_area", x: 3, y: 19, width: 20, height: 12 },
  );
  m.portals.push({ id: "pantano-floresta", x: 44, y: 17, targetMap: "floresta", targetX: 2, targetY: 32 });
  m.npcs.push({
    id: "erveira-pantano", name: "Velha Marga, a Erveira", x: 24, y: 9, sprite: "npc_elder",
    dialogue: [
      "O brejo dá as melhores ervas — e os piores vizinhos.",
      "O sapo gigante do Coração do Brejo já engoliu três chapéus meus.",
    ],
  });
  m.monsterSpawns.push(
    { monsterId: "sapo_gigante", x: 10, y: 13, radius: 4, count: 2 },
    { monsterId: "jacare", x: 34, y: 21, radius: 3, count: 2 },
    { monsterId: "slime_pantano", x: 17, y: 27, radius: 4, count: 3 },
    { monsterId: "tartaruga_mordedora", x: 38, y: 13, radius: 3, count: 2 },
    { monsterId: "libelula", x: 12, y: 10, radius: 4, count: 3 },
  );
  return m;
}

// ---------------------------------------------------------------------------
// CASTELO — fortaleza montada SÓ com o kit modular do Pacote 05
// (muralhas, cantos, torres, torretas, portão e torreão), pátio de
// pedra com guardas e a capitania, e os campos de monstros de
// montanha/elite nos arredores. Portal dentro do portão, de volta
// para a praça.
// ---------------------------------------------------------------------------
function buildCastelo() {
  const m = makeMap("castelo", "Castelo de Harcal", 56, 40, "grass_light_1");
  m.rectVar(0, 0, 56, 40, GRASS_L);
  m.rectVar(46, 0, 10, 14, GRASS_D); // encosta NE
  m.rectVar(0, 30, 9, 10, GRASS_D); // bosque SO
  // pátio interno de pedra
  m.rectVar(12, 9, 32, 23, STONE);
  // estrada do portão para o sul
  m.rectVar(26, 34, 3, 6, PATH);

  // --- muralhas do kit (pegadas e colisões vêm do manifest) -------
  // parede norte (y=7; as torres sobem até y=6)
  m.placeBuilding("muralha_canto", 10, 7);
  m.placeBuilding("muralha_reta", 12, 7);
  m.placeBuilding("muralha_reta", 15, 7);
  m.placeBuilding("torre_castelo", 18, 6);
  m.placeBuilding("muralha_reta", 20, 7);
  m.placeBuilding("muralha_janela", 23, 7);
  m.placeBuilding("muralha_reta", 26, 7);
  m.placeBuilding("torre_castelo", 29, 6);
  m.placeBuilding("muralha_reta", 31, 7);
  m.placeBuilding("muralha_reta", 34, 7);
  m.placeBuilding("muralha_janela", 37, 7);
  m.placeBuilding("muralha_reta", 40, 7);
  m.placeBuilding("muralha_canto", 43, 7);
  // parede sul (y=32; torres y=31..33 e o portão no centro)
  m.placeBuilding("muralha_canto", 10, 32);
  m.placeBuilding("muralha_reta", 12, 32);
  m.placeBuilding("muralha_reta", 15, 32);
  m.placeBuilding("torre_castelo", 18, 31);
  m.placeBuilding("muralha_reta", 20, 32);
  m.placeBuilding("muralha_reta", 23, 32);
  m.placeBuilding("portao_castelo", 26, 32);
  m.placeBuilding("muralha_reta", 29, 32);
  m.placeBuilding("torre_castelo", 32, 31);
  m.placeBuilding("muralha_reta", 34, 32);
  m.placeBuilding("muralha_janela", 37, 32);
  m.placeBuilding("muralha_reta", 40, 32);
  m.placeBuilding("muralha_canto", 43, 32);
  // paredes laterais: torres e torretas empilhadas (x=10 e x=43)
  for (const sideX of [10, 43]) {
    m.placeBuilding("torre_castelo", sideX, 9);
    m.placeBuilding("torre_castelo", sideX, 12);
    m.placeBuilding("torreta_arqueiros", sideX, 15);
    m.placeBuilding("torre_castelo", sideX, 18);
    m.placeBuilding("torre_castelo", sideX, 21);
    m.placeBuilding("torreta_arqueiros", sideX, 24);
    m.placeBuilding("torre_castelo", sideX, 27);
    m.placeBuilding("muralha_canto", sideX, 30);
  }
  // torreão (a torre de menagem) no centro-norte do pátio
  m.placeBuilding("torreao", 26, 10);

  // --- interior: monumento, braseiros, bancos e área de treino ----
  m.placeDecor("statue", 28, 20);
  m.placeDecor("brazier_lit_1", 14, 12);
  m.placeDecor("brazier_lit_1", 41, 12);
  m.placeDecor("brazier_lit_1", 14, 29);
  m.placeDecor("brazier_lit_1", 41, 29);
  m.placeDecor("lamp_post_lit", 20, 16);
  m.placeDecor("lamp_post_lit", 35, 16);
  m.placeDecor("bench", 24, 24);
  m.placeDecor("bench", 31, 24);
  m.placeDecor("fence_wood_v", 15, 22);
  m.placeDecor("fence_wood_v", 15, 23);
  m.placeDecor("fence_wood_v", 15, 24);
  m.placeDecor("fence_wood_h", 16, 25);
  m.placeDecor("fence_wood_h", 17, 25);
  m.placeDecor("fence_wood_h", 18, 25);
  m.placeDecor("hay_bale", 16, 23);

  // --- arredores: árvores e rochas fora das muralhas --------------
  const spawns = [[50, 11], [48, 20], [51, 26], [52, 15], [20, 3], [6, 20]];
  const reserved = new Set();
  for (const [sx, sy] of spawns) for (let dx = -1; dx <= 1; dx++) reserved.add(`${sx + dx},${sy}`);
  for (let y = 1; y <= 38; y++)
    for (let x = 1; x <= 54; x++) {
      if (x >= 8 && x <= 46 && y >= 4 && y <= 34) continue; // castelo + margem
      if (x >= 25 && x <= 29 && y >= 33) continue; // estrada do portão
      if (reserved.has(`${x},${y}`)) continue; // pontos de spawn
      if ((x * 31 + y * 57 + x * y * 13) % 8 === 0)
        m.placeDecor((x + y) % 2 === 0 ? "tree_oak" : "tree_pine", x, y);
      else if ((x * 11 + y * 23 + x * y * 3) % 17 === 0) m.placeDecor("rock_large", x, y);
    }
  // borda de árvores (ao sul, pinheiros fora da estrada do portão)
  const borderTrees = ["tree_oak", "tree_pine", "tree_blossom", "tree_oak"];
  let bi = 0;
  for (let x = 0; x < 56; x++) {
    m.placeDecor(borderTrees[bi++ % 4], x, 0);
    if (![26, 27, 28, 29].includes(x)) m.placeDecor("tree_pine", x, 39);
  }
  for (let y = 1; y < 39; y++) {
    m.placeDecor(borderTrees[bi++ % 4], 0, y);
    m.placeDecor(borderTrees[bi++ % 4], 55, y);
  }

  m.spawn = { x: 27, y: 29 };
  m.zones.push(
    { id: "castelo", name: "Castelo de Harcal", type: "city", x: 10, y: 6, width: 35, height: 28 },
    { id: "area-monstros-castelo", name: "Campos Sombrios (área de monstros)", type: "monster_area", x: 46, y: 3, width: 9, height: 34 },
    { id: "bosque-oeste", name: "Bosque Oeste (área de monstros)", type: "monster_area", x: 1, y: 14, width: 8, height: 13 },
  );
  m.portals.push({ id: "castelo-praca", x: 27, y: 31, targetMap: "praca", targetX: 25, targetY: 1 });
  m.npcs.push(
    { id: "guarda-portao-castelo", name: "Guarda Tomás", x: 25, y: 30, sprite: "npc_guard",
      dialogue: ["Alto! ...Ah, é você. O castelo está aberto aos aliados de Harcal."] },
    { id: "guarda-portao-2-castelo", name: "Guarda Heitor", x: 29, y: 30, sprite: "npc_guard",
      dialogue: ["Da torreta os arqueiros veem até a floresta.", "Fora das muralhas, os campos são dos monstros. Vá armado."] },
    { id: "capitao-castelo", name: "Capitão Breno", x: 24, y: 16, sprite: "npc_captain",
      dialogue: ["Mantenho esta fortaleza desde antes da praça ter nome.", "O ciclope dos campos do leste já derrubou duas patrulhas."] },
    { id: "cavaleiro-castelo", name: "Sir Roland, o Cavaleiro", x: 31, y: 23, sprite: "hero_knight",
      dialogue: ["Treino aqui todas as manhãs.", "Quando estiver pronto, encare o lobo alfa dos campos."] },
  );
  m.monsterSpawns.push(
    { monsterId: "cabra_brava", x: 50, y: 11, radius: 3, count: 2 },
    { monsterId: "aguia", x: 48, y: 20, radius: 4, count: 2 },
    { monsterId: "lobo_alfa", x: 51, y: 26, radius: 3, count: 1 },
    { monsterId: "ciclope", x: 52, y: 15, radius: 3, count: 1 },
    { monsterId: "goblin_xama", x: 20, y: 3, radius: 3, count: 2 },
    { monsterId: "esqueleto_arqueiro", x: 6, y: 20, radius: 3, count: 2 },
  );
  return m;
}

save(buildPraca());
save(buildFloresta());
save(buildCaverna());
save(buildDeserto());
save(buildGelo());
save(buildPantano());
save(buildCastelo());
console.log("Mapas em", serverDir, "e", clientDir);
