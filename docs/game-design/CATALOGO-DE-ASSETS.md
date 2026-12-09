# Catálogo de assets — contrato oficial

## Ordem de trabalho oficial (do usuário)

1. Padrão artístico e catálogo de assets
2. Tilesets/terrenos
3. Natureza/decoração
4. Personagens/NPCs
5. Monstros/pets
6. Construções/equipamentos
7. Cidade + floresta de demonstração (com os pacotes aprovados)
8. Integração ao motor Canvas
9. Conexão cliente↔servidor Node

As fases de código (multiplayer, contas, mundo etc.) seguem o plano
das Etapas 1–12; a integração visual dos pacotes ao motor acontece
conforme cada pacote for **validado pelo usuário** — não se avança
para o próximo pacote antes da validação do anterior.

## A regra do catálogo

**Nenhum sprite aleatório.** Todo asset entra por um CATÁLOGO com:
`id`, `name`, `category`, dimensões (`frameWidth`/`frameHeight` ou
`rect`), `animations` (quando animado) e o arquivo de configuração
do pacote. O motor (`AssetManager`) carrega qualquer asset **pelo
catálogo**: um futuro "Boss 50" ou "Pet 100" entra apenas como nova
entrada de configuração, sem tocar no código do motor.

## Formato 1 — Pacote de tileset (terrenos, Pacote 01)

Pasta por conjunto, em `assets/tilesets/<conjunto>/`:

```
<conjunto>/
  manifest.json   { name, version, tileSize, sheet, coords, tiles: [{id, name, solid}] }
  <sheet>.png     spritesheet do conjunto
  <coords>.json   { "<nomeDoTile>": {x, y, w, h}, ... }
```

- Os **ids dos tiles vêm do manifest**; as coordenadas vêm do JSON
  de coordenadas, indexado pelo **nome** do tile.
- Consumo no motor: `AssetManager.loadTileset(nome, caminhoDoManifest)`
  (async, cache por nome) e `Renderer.drawTile({tileset, tileId, x, y})`.

## Formato 2 — Catálogo genérico (personagens, monstros, pets, construções, itens)

Um JSON por pacote:

```json
{
  "name": "pacote-personagens",
  "version": 1,
  "entries": [
    {
      "id": "char.hero",
      "name": "Aventureiro",
      "category": "character",
      "sheet": "hero.png",
      "frameWidth": 32,
      "frameHeight": 32,
      "animations": {
        "down":  { "row": 0, "frames": [0, 1, 2], "frameMs": 125 },
        "left":  { "row": 1, "frames": [3, 4, 5], "frameMs": 125 },
        "right": { "row": 2, "frames": [6, 7, 8], "frameMs": 125 },
        "up":    { "row": 3, "frames": [9, 10, 11], "frameMs": 125 }
      }
    },
    { "id": "pet.100", "name": "Pet futuro", "category": "pet", "sheet": "pet_100.png",
      "frameWidth": 32, "frameHeight": 32 }
  ]
}
```

- Assets estáticos usam `rect: {x, y, w, h}` em vez de frames.
- Consumo no motor: `AssetManager.loadCatalog(caminho)`,
  `AssetManager.getAsset(id)`, `Renderer.drawSprite({asset: id, frame, x, y})`.

## Estado

- Motor: `loadTileset` + `loadCatalog` + `Renderer.drawTile/drawSprite`
  implementados e testados (13 testes do cliente) contra um **pacote
  de teste no mesmo formato** (`client/public/assets/tilesets/teste/`
  e `client/public/assets/catalogo.json`, gerados por
  `tools/gen-test-assets.mjs`).
- **Pendência:** o Pacote 01 real (em `assets/tilesets/`, produzido
  separadamente) ainda não estava na pasta na última verificação —
  quando for entregue/validado, a integração é trocar o caminho do
  manifest nos mapas; nenhum código muda.
