# Social (Etapa 10)

## Chat

Serviço de processo (`server/src/social/ChatService.ts`) que
atravessa as salas: cada sala registra seus clientes ao entrar.
Canais:

- **local** — só o mapa atual (broadcast da própria sala);
- **global** — todos os jogadores online, em qualquer mapa;
- **privado** — um personagem online, pelo nome;
- **sistema** — avisos do servidor e anúncios da administração.

Proteções (todas no servidor):

- a identidade é o nome do personagem **da sessão** — o cliente
  nunca diz quem é;
- **rate limit anti-spam**: intervalo mínimo de 500 ms e no máximo
  5 mensagens a cada 5 s por cliente; o excedente cai e o remetente
  é avisado;
- mensagens de 1 a 200 caracteres;
- chat privado respeita **bloqueios** (qualquer direção bloqueia a
  entrega, sem revelar o motivo ao remetente).

No cliente: painel de chat em DOM (Enter abre/envia, Esc sai),
`/g texto` = global, `/w Nome texto` = privado, sem prefixo =
local.

## Moderação por ROLE

Comandos no chat: `/kick <personagem>` expulsa o jogador e
`/anunciar <texto>` fala como "Administração" a todos. Ambos
exigem a **ROLE `admin` da conta** (coluna `accounts.role`, que
viaja no access token) — **nunca o nome do personagem**. Quem não
é admin recebe "Comando restrito à administração". Toda expulsão é
registrada no log do servidor.

## Amigos, bloqueios e denúncias (HTTP, `/social/*`)

- `POST /social/friends/request {name}` — pedido por nome do
  personagem; `POST /social/friends/respond {name, accept}`;
  `GET /social/friends` (com status e **online** em tempo real);
  `DELETE /social/friends/:name`.
- `POST /social/block {name}` / `DELETE /social/block/:name` —
  bloquear também desfaz a amizade.
- `POST /social/report {name, reason}` — denúncia persistida em
  `reports` para a moderação.
- `GET /social/profile/:name` — **perfil público**: nome, nível,
  XP, aparência, clã e online. Nunca expõe e-mail nem dados da
  conta (e não exige login).

## Party

Serviço de processo (`PartyService.ts`), membros podem estar em
mapas diferentes. `PARTY_INVITE {targetName}` (alvo online, com
conta), o convidado recebe `PARTY_INVITED` e responde com
`PARTY_ACCEPT` (convite expira em 60 s); `PARTY_UPDATE` mantém
todos sincronizados (membros e líder); `PARTY_LEAVE` sai — a
liderança passa ao próximo membro e a party vazia se desfaz.
Desconectar também sai da party. Convidados (sem conta) não usam
party.

## Clãs

`POST /social/clans {name}` (nome único, validado como nome de
personagem), `POST /social/clans/join {name}`,
`POST /social/clans/leave`, `GET /social/clans` (lista com nº de
membros) e `GET /social/clans/mine`. Uma conta só pode estar em um
clã (`clan_members.account_id` único). O líder que sai passa a
liderança ao membro mais antigo; o último membro desfaz o clã.

## Cliente

- `client/src/ui/ChatPanel.ts` — chat com histórico (50 linhas).
- `client/src/ui/SocialPanel.ts` — tecla **O**: party (convidar/
  aceitar/sair), amigos e clãs.
- `client/src/network/SocialClient.ts` — chamadas HTTP com o token
  da conta logada.

Protocolo v8. Migration `005_social.sql`: `friendships` (par
ordenado de contas), `clans`, `clan_members`, `blocks`, `reports`.
