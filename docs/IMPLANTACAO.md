# Implantação e operação (Etapa 12)

## Ambientes

| Ambiente | NODE_ENV | Banco | Convidados | Uso |
|---|---|---|---|---|
| Desenvolvimento | `development` | `harcal` local (ou docker-compose) | permitidos | codar e testar à mão |
| Homologação | `test` (ou `production` com dados falsos) | banco próprio de homologação | conforme `ALLOW_GUESTS` | validar a versão antes do público |
| Produção | `production` | banco de produção | **negados por padrão** | teste público |

Regras de produção (impostas pelo código):

- `JWT_SECRET` é **obrigatório** (mín. 32 caracteres, diferente do
  padrão de desenvolvimento) — sem ele o servidor **não sobe**
  (`server/src/config.ts`).
- `ALLOW_GUESTS` padrão é `false` em produção: só contas entram.
- Stacks de erro nunca vazam nas respostas em produção.

## Variáveis de ambiente

Ver `.env.example` na raiz. Principais: `PORT`, `DATABASE_URL`,
`JWT_SECRET`, `LOG_LEVEL`, `ROOM_MAX_CLIENTS`,
`RECONNECT_WINDOW_SECONDS`, `ACCESS_TOKEN_TTL_SECONDS`,
`REFRESH_TOKEN_TTL_DAYS`, `ALLOW_GUESTS`. Nenhum segredo existe no
cliente: o frontend só conhece `VITE_COLYSEUS_URL`/`VITE_API_URL`
(URLs públicas) e os tokens do próprio usuário.

## Subindo do zero

```bash
npm install
cp .env.example .env        # ajuste JWT_SECRET e DATABASE_URL
npm run db:up               # PostgreSQL via docker-compose (ou use um local)
npm run db:migrate          # migrations (também rodam no boot do servidor)
npm run build               # shared -> server -> client
npm start                   # servidor compilado (dist/)
npm run preview -w @harcal/client   # cliente compilado, se necessário
```

Sem Docker, o PostgreSQL pode ser o serviço local da máquina
(nesta VM: pacote `postgresql` via apt; script idempotente de
reparo em `tools/setup-postgres.sh`).

## Deploy no Render + banco Neon

Arquitetura do deploy público: **um único serviço** no Render
(plano free) rodando o servidor compilado, que serve API + WebSocket
+ cliente web na mesma porta (`server/src/static-client.ts`), e o
**PostgreSQL no Neon** (plano gratuito, sem expiração), ligado pela
variável `DATABASE_URL`. O blueprint está em `render.yaml` na raiz.

Pré-requisito: o repositório precisa estar no GitHub
(`igorgauford/harcal-mmorpg`) — o Render deploya a partir dele.

### 1. Criar o banco no Neon

1. Acesse https://console.neon.tech e crie uma conta (login com
   GitHub/Google serve).
2. **New Project** → nome `harcal-mmorpg` → região a mais próxima
   (ex.: AWS São Paulo, se disponível) → **Create Project**.
3. No painel do projeto, abra **Connection Details** e copie a
   *connection string* (formato
   `postgresql://usuario:senha@host.neon.tech/banco?sslmode=require`).
   Guarde-a só para colar no Render — **não** a coloque em arquivo
   nenhum do repositório.

### 2. Criar o serviço no Render

1. Acesse https://dashboard.render.com → **New + → Blueprint**.
2. Conecte a conta do GitHub e selecione o repositório
   `igorgauford/harcal-mmorpg`. O Render lê o `render.yaml`
   (build `npm install && npm run build`, start `npm start`,
   health check em `/health`).
3. O blueprint pede as variáveis marcadas `sync: false`:
   - `DATABASE_URL`: a connection string do Neon (passo 1).
   - `JWT_SECRET`: um segredo NOVO de no mínimo 32 caracteres.
     Gere com `openssl rand -hex 32` numa máquina sua e cole aqui.
     Sem ele (ou com o padrão de desenvolvimento) o servidor **não
     sobe** em produção — é proposital.
   - `GM_EMAILS`: o e-mail da conta do dono do jogo (role `admin`
     automática no cadastro/login; ver `.env.example`).
   As demais já têm valor no blueprint (`NODE_ENV=production`,
   `LOG_LEVEL=info`, `ROOM_MAX_CLIENTS=50`, `ALLOW_GUESTS=false`).
   `PORT` não se declara: o Render injeta e o servidor já a lê.
4. **Create Blueprint / Apply** e acompanhe o primeiro deploy nos
   logs: build do monorepo → servidor sobe → migrations aplicadas
   no boot (5 arquivos) → `GET /health` respondendo
   `{"status":"ok","env":"production","db":"up"}`.

### 3. Conferir o jogo no ar

1. Abra a URL do serviço (`https://harcal-mmorpg.onrender.com` ou a
   que o Render mostrar): a página do jogo carrega servida pelo
   próprio servidor.
2. Crie a conta com o e-mail de `GM_EMAILS` — ela já nasce `admin`.
3. Crie um personagem e entre no mundo (o WebSocket usa a mesma
   origem; nenhuma `VITE_*` é necessária neste deploy).

### Observações do plano gratuito

- O serviço free do Render **dorme** após ~15 min sem acesso; o
  primeiro acesso seguinte demora ~30–60 s (cold start). O banco
  Neon free também pausa por inatividade e acorda em segundos —
  os dois efeitos somados explicam uma primeira abertura lenta.
- Atualizar o jogo = dar push na branch principal do GitHub: o
  Render rebuilda e redeploya sozinho (as migrations rodam no boot;
  dados não se perdem).
- Backup no Neon: o plano free tem point-in-time restore de 24 h;
  para além disso, use o `pg_dump` da seção de backup apontando
  para a `DATABASE_URL` do Neon.

## Processo de atualização

1. `git pull` na branch principal (um commit por etapa, sempre com
   build e testes verdes).
2. `npm install` (se dependências mudaram).
3. `npm run build` — as migrations rodam automaticamente no boot;
   confira o log de subida.
4. Reinicie o processo do servidor; o cliente é estático (Vite
   build) e pode ser servido de qualquer host de arquivos.
5. Verifique `GET /health` (`status: ok`, `db: up`) e faça um login
   de fumaça.

Atualizações **não** apagam dados: migrations são aditivas e
versionadas em `server/src/database/migrations/` com registro em
`schema_migrations`.

## Backup e restauração (testado na Etapa 12)

```bash
export PGPASSWORD=<senha>
pg_dump -h localhost -U harcal -Fc harcal -f backup-$(date +%F).dump
createdb -h localhost -U harcal -O harcal harcal_restore
pg_restore -h localhost -U harcal -d harcal_restore backup-AAAA-MM-DD.dump
```

Na verificação de 2026-12-09: dump de 37.075 bytes do banco de
teste social, restauração completa em banco novo e contagens
idênticas (accounts 7 = 7, characters 7 = 7). Recomendação
operacional: backup diário com retenção de 7 dias e um restore de
conferência por semana.

## Logs e saúde

- Logs estruturados (pino) com nível por `LOG_LEVEL`.
- `GET /health`: status, ambiente, banco (`up`/`down`), uptime.
- Moderação: expulsões por `/kick` são registradas em log com
  admin e alvo.

## Limites conhecidos

- Uma única instância de servidor: chat global/party vivem na
  memória do processo (multi-instância exigiria um barramento,
  ex.: Redis — fora do escopo desta fase).
- O teste de carga (ver `RELATORIO-PRONTIDAO.md`) validou 100
  convidados simultâneos numa sala nesta VM sem falhas; o ponto de
  ruptura acima disso **não foi medido**.
