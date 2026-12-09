# Comandos

Todos os comandos são executados a partir da **raiz** do projeto
(`harcal-mmorpg/`), salvo indicação contrária. Pré-requisitos: Node.js
>= 20 e npm. Para o banco de desenvolvimento: Docker (opcional nesta fase).

## Instalação (uma vez)

```bash
npm install            # instala os 3 pacotes do monorepo (workspaces)
cp .env.example .env   # cria a configuração local (ajuste se precisar)
```

## Desenvolvimento

```bash
npm run dev            # servidor + cliente juntos
npm run dev:server     # só o servidor  -> http://localhost:2567 (health: /health)
npm run dev:client     # só o cliente   -> http://localhost:5173
```

## Banco de dados (desenvolvimento, opcional nesta fase)

```bash
npm run db:up          # sobe o PostgreSQL (docker compose)
npm run db:down        # derruba o PostgreSQL
```

Sem o banco, o servidor sobe mesmo assim e o `/health` mostra `db: "down"`.

## Verificação

```bash
npm run typecheck      # compila o shared e roda tsc --noEmit em server e client
npm run build          # build completo: shared -> server (dist) -> client (dist)
curl http://localhost:2567/health   # com o servidor rodando
```

## Produção

```bash
npm run build          # gera server/dist e client/dist
npm start              # sobe o servidor compilado (node server/dist/index.js)
# o cliente em produção é o conteúdo estático de client/dist
# (pode ser conferido localmente com: npm run preview -w @harcal/client)
```

## Estrutura rápida

```bash
npm ls --workspaces    # pacotes do monorepo
```
