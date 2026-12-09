import { Game } from "./engine/Game";
import { BootScene } from "./scenes/BootScene";
import { WorldScene } from "./scenes/WorldScene";
import { AuthClient } from "./network/AuthClient";
import { LoginScreen } from "./ui/LoginScreen";
import { clientConfig } from "./config";
import { logger, setLogLevel, type LogLevel } from "./logger";

setLogLevel(clientConfig.logLevel as LogLevel);

// Tratamento global de erros do cliente: nada some em silêncio.
window.addEventListener("error", (event) => {
  logger.error("Erro global não tratado", event.error ?? event.message);
});
window.addEventListener("unhandledrejection", (event) => {
  logger.error("Promise rejeitada sem tratamento", event.reason);
});

/**
 * Bootstrap do cliente (motor próprio em Canvas 2D — sem Phaser):
 * canvas -> assets -> tela inicial (Etapa 11: login/personagens ou
 * convidado) -> cena do mundo -> loop do motor. A MESMA instância de
 * AuthClient é compartilhada entre a tela inicial e a cena.
 */
async function bootstrap(): Promise<void> {
  const canvas = document.getElementById("game") as HTMLCanvasElement | null;
  if (!canvas) throw new Error("Canvas #game não encontrado no HTML");
  const game = new Game(canvas);
  const assets = await BootScene.loadAssets();
  const auth = new AuthClient();
  const selection = await new LoginScreen(document.body, auth).start();
  const world = new WorldScene(game, assets, auth);
  if (selection.mode === "character") {
    await world.init(selection.character.mapId, { character: selection.character });
  } else {
    await world.init("praca", { playerName: selection.playerName });
  }
  game.start(world);
  logger.info("Harcal client iniciado (motor Canvas próprio)", {
    colyseusUrl: clientConfig.colyseusUrl,
  });
}

bootstrap().catch((err) => {
  logger.error("Falha fatal na inicialização do cliente", err);
  const status = document.getElementById("status");
  if (status) status.textContent = "Falha ao carregar o jogo. Veja o console.";
});
