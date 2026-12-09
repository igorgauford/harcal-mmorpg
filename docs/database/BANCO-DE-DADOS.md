# Banco de dados — PostgreSQL

## Como o banco é provido nesta VM

- Docker **não** está disponível nesta VM. O PostgreSQL 16 foi
  instalado via `apt` (`sudo apt-get install postgresql`) e roda como
  serviço do sistema. O `docker-compose.yml` do projeto continua
  válido para ambientes com Docker.
- ⚠️ A instalação via apt vive fora de `~/workspace` — se a VM for
  substituída, reinstale e recrie papel/bancos (passos abaixo).
- Papel e bancos locais (mesmas credenciais do `.env.example`):
  - role `harcal` (LOGIN, CREATEDB) com a senha de desenvolvimento;
  - banco `harcal` (dev) e `harcal_test` (testes, criado pelo
    próprio teste de integração quando falta).

## Migrations

- Arquivos SQL numerados em `server/src/database/migrations/`
  (`001_accounts_characters.sql`, ...), aplicados em ordem, cada um
  numa transação, com registro em `schema_migrations`.
- Runner: `server/src/database/migrate.ts` — roda no boot do
  servidor (se o banco estiver acessível) e via CLI
  `npm run db:migrate -w @harcal/server`.
- Sem banco acessível, o servidor sobe em modo degradado (contas
  indisponíveis) e loga o aviso — nunca quebra o boot.

## Tabelas (migration 001)

| Tabela | Conteúdo |
|---|---|
| `accounts` | id (uuid), email (único, minúsculas), `password_hash` (scrypt), `role` (`player`/`admin` — moderação é por ROLE, nunca por nome), timestamps |
| `refresh_tokens` | account_id, `token_hash` (SHA-256 do token opaco), expires_at, revoked_at — rotação a cada refresh e revogação no logout |
| `characters` | account_id (dono), nome + `name_lower` com **índice único parcial** (só entre não excluídos), appearance, level, xp, coins, map_id, x, y, dir, `attributes` (jsonb), `deleted_at` (exclusão lógica) |

## Segurança

- Senhas: **scrypt** (node:crypto) com sal aleatório por senha,
  formato `scrypt$N$r$p$sal$hash`, comparação `timingSafeEqual`.
  Hash/senha **nunca** saem em respostas da API (`AccountPublic`).
- Access token: JWT HS256 curto assinado só no servidor
  (`JWT_SECRET` nunca vai ao frontend); refresh token opaco com
  hash no banco.
- Nome de personagem: único globalmente (entre ativos), validado
  por função pura do shared (tamanho, caracteres, lista de nomes
  reservados — GM/Admin/etc. não podem ser usados por jogadores).
- Toda operação de personagem filtra por `account_id` do token:
  uma conta não lê, usa nem exclui personagens de outra (404).

## Persistência em jogo

- Entrar na sala com `token + characterId`: o `onAuth` do Colyseus
  valida o JWT e a autoria; nome/posição/direção salvos são usados.
  ⚠️ No Colyseus 0.15, o retorno do `onAuth` fica em **`client.auth`**
  (não `client.userData` — bug encontrado e corrigido nesta etapa).
- Posição é salva ao sair (saída consentida ou fim da janela de
  reconexão) e por autosave periódico da sala.
