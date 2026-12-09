import { AssetManager } from "../engine/AssetManager";
import { logger } from "../logger";

/**
 * Inicialização (motor próprio): carrega os CATÁLOGOS de assets
 * REAIS (gerados por `tools/sync-assets.mjs` a partir dos pacotes
 * aprovados em `assets/`) — pela regra do catálogo, o motor só
 * conhece assets registrados neles. Os tilesets e mapas são
 * carregados sob demanda pela cena do mundo.
 *
 * Três catálogos: entidades (personagens/monstros/pets), mundo
 * (decoração/construções, desenhados a partir dos mapas) e itens
 * (ícones do inventário).
 */
export class BootScene {
  /** Carrega os catálogos globais e devolve o AssetManager pronto. */
  static async loadAssets(): Promise<AssetManager> {
    const assets = new AssetManager();
    await assets.loadCatalog("assets/catalogo.json");
    await assets.loadCatalog("assets/catalogo-mundo.json");
    await assets.loadCatalog("assets/catalogo-itens.json");
    logger.info("Catálogos de assets carregados", {
      personagens: assets.assetIdsByCategory("character").length,
      monstros: assets.assetIdsByCategory("monster").length,
      pets: assets.assetIdsByCategory("pet").length,
      decor: assets.assetIdsByCategory("decor").length,
      construcoes: assets.assetIdsByCategory("building").length,
      itens: assets.assetIdsByCategory("item").length,
    });
    return assets;
  }
}
