# Multiplayer Autoritativo (Etapa 3)

Multiplayer real com Colyseus 0.15 (API atual da versão instalada) e
WebSocket. O servidor é a AUTORIDADE: o cliente nunca define a própria
posição.

## Protocolo de comandos

| Mensagem | Direção | Payload | Significado |
| --- | --- | --- | --- |
| `input` | cliente → servidor | `{ dx, dy, seq }` | Vetor de direção DESEJADO. O servidor normaliza o módulo para ≤ 1. |
| `ping` / `pong` | ambos | `{ at }` | Latência (diagnóstico). |

Não existe mensagem de posição. O estado sincronizado (`WorldState`)
carrega, por jogador: `id`, `name` (nickname exibido acima do
personagem), `x`, `y` (a verdade), `dir`, `moving`, `connected`,
`mapId`. Patch rate 20 Hz; simulação de movimento em tick de 20 Hz
(`setSimulationInterval`).

## Autoridade do servidor

- **Velocidade:** o servidor integra o movimento com a velocidade
  oficial (`PlayerConstants.SPEED_PX_PER_SEC = 170`). Vetores com
  módulo > 1 são normalizados — teleporte e speed-hack por mensagem
  são impossíveis por construção.
- **Colisão:** cada passo usa `moveWithCollision` do @harcal/shared
  contra os dados do mapa carregados pelo `MapService` (sob demanda).
- **Nickname:** validado no servidor (2–20 caracteres, sem controles).
- **Sessão:** cada jogador é identificado pelo `sessionId` do
  Colyseus, exposto no estado e nos logs.

## Cliente

- **Predição:** o jogador local move na hora com as mesmas funções/
  velocidade do servidor; `reconcile()` corrige divergências (snap
  > 64 px; ajuste de 25% se perto).
- **Interpolação:** jogadores remotos usam buffer de snapshots e são
  renderizados ~120 ms no passado, interpolando entre dois snapshots
  (movimento suave a 20 Hz de patch). Direção/animação vêm do delta.
- **Envio de entrada:** `NetworkClient.sendInput` envia na mudança do
  vetor e repete a cada 150 ms enquanto ele for ≠ 0 (heartbeat).

## Entrada, saída e reconexão

- Saída consentida: a entidade é removida na hora.
- Queda de conexão (sem consentimento): a entidade PERMANECE no
  estado, marcada `connected = false`, e o servidor aguarda
  `allowReconnection` pela janela configurável
  (`RECONNECT_WINDOW_SECONDS`, padrão 30). O cliente guarda o
  `reconnectionToken` e reconecta sozinho (até 5 tentativas),
  recuperando a mesma sessão, entidade e posição.
- **Limite de sala:** `maxClients` da sala, configurável por
  `ROOM_MAX_CLIENTS` (padrão 50).

## Testes (executados — `server/test/multiplayer.test.ts`)

Servidor real + clientes Colyseus reais (colyseus.js), **5/5**:

1. Dois clientes na mesma sala: A anda, B vê A andar (≥ 40 px) com
   `dir = "right"`.
2. Velocidade impossível (vetor módulo 50) é limitada: deslocamento
   dentro do máximo físico da velocidade oficial.
3. Colisão: andando para o norte, o jogador para no muro (posição
   final caminhável, `tileY >= 9`).
4. Reconexão: queda sem consentimento + `reconnect(token)` recupera a
   mesma sessão, a entidade e a posição (± 20 px).
5. Limite de sala: com `ROOM_MAX_CLIENTS=2`, o terceiro cliente via
   `joinById` é recusado.

## Problemas encontrados e corrigidos nesta etapa

- **Estado não sincronizava** (mapa de jogadores chegava vazio ao
  cliente): o `tsconfig` do servidor herdava `useDefineForClassFields`
  ativo (padrão do target ES2022), que quebra o rastreamento de
  mudanças dos decoradores `@type` do @colyseus/schema. Correção:
  `"useDefineForClassFields": false` em `server/tsconfig.json`
  (recomendação da documentação do Colyseus).
- **Testes lendo o estado:** o objeto de estado do Colyseus é VIVO;
  os testes agora copiam snapshots de valores antes de comparar.
