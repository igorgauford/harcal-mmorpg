# Relatório de prontidão — teste público (Etapa 12)

Data: 2026-12-09. Ambiente de medição: a VM de desenvolvimento do
projeto (1,5 CPU compartilhada, ~6 GB RAM), PostgreSQL 16 local.
Cada verificação abaixo foi EXECUTADA; o que não foi testado está
marcado como tal — nada aqui é estimativa.

## Verificações e resultados

| # | Verificação | Resultado |
|---|---|---|
| 1 | Build completo (shared → server → client) | ✅ verde, 0 erros TS |
| 2 | Typecheck dos 3 pacotes | ✅ verde |
| 3 | Suíte do servidor | ✅ **38/38** testes |
| 4 | Suíte do cliente | ✅ **20/20** testes |
| 5 | Anti-duplicação de itens/moedas | ✅ coberto nas Etapas 7/9 (coleta/equipar/loja idempotente por `requestId`, livro-razão) — suíte verde |
| 6 | Autoridade de movimento | ✅ Etapa 3 (servidor simula; speed hack impossível por construção) — suíte verde |
| 7 | Reconexão | ✅ Etapa 3 (janela de 30 s, token de reconexão) — suíte verde |
| 8 | Persistência após restart do servidor | ✅ **teste novo** `persistence.test.ts`: conta + personagem sobrevivem a matar e religar o processo (mesmo id) |
| 9 | Backup + restore do PostgreSQL | ✅ executado: dump 37.075 bytes; restore em banco novo com contagens idênticas (accounts 7=7, characters 7=7) |
| 10 | Segredos no frontend | ✅ busca por `JWT_SECRET`/`DATABASE_URL`/senhas em `client/src` e `shared/src`: **nenhum**; `.env` não é rastreado pelo Git (só `.env.example`) |
| 11 | JWT em produção | ✅ **endurecido nesta etapa**: sem `JWT_SECRET` próprio (≥32 chars) o servidor em `NODE_ENV=production` se recusa a subir |
| 12 | Senhas | ✅ scrypt (node:crypto) com sal; refresh tokens opacos com SHA-256 no banco, rotação e revogação no logout (Etapa 4) |
| 13 | Moderação | ✅ por ROLE de conta (`/kick`, `/anunciar`), nunca por nome (Etapa 10) |
| 14 | Logs e saúde | ✅ pino estruturado; `GET /health` com `db: up/down` e uptime |
| 15 | Ambientes dev/homologação/produção | ✅ documentados em `IMPLANTACAO.md`; padrões seguros por ambiente no `config.ts` |
| 16 | Processo de atualização | ✅ documentado em `IMPLANTACAO.md` (migrations aditivas no boot) |

## Teste de carga (medido, `tools/load-test.mjs`)

Bots convidados na sala da praça, fases cumulativas, 10 s de
permanência andando por fase, servidor dedicado
(`ROOM_MAX_CLIENTS=200`). Resultado bruto em
`tools/load-test-result.json`:

| Fase | Joins OK | Falhas | Vivos após 10 s | Join médio | Join p95 | RSS servidor |
|---|---|---|---|---|---|---|
| 20 | 20 | 0 | 20 | 15 ms | 54 ms | 65 MB |
| 50 | 50 | 0 | 50 | 11 ms | 36 ms | 65 MB |
| 100 | 100 | 0 | 100 | 12 ms | 41 ms | 65 MB |

Saúde final do servidor: `status: ok`, `db: up`.
**Ponto de ruptura: NÃO encontrado até 100** — cargas maiores não
foram medidas nesta VM e este relatório não inventa um número.

## Limitações conhecidas (não bloqueiam o teste público fechado)

1. **Instância única**: chat global e party vivem na memória do
   processo; escalar para várias instâncias exige barramento
   externo (ex.: Redis) — trabalho futuro.
2. **Suíte ocasionalmente intermitente**: em execuções repetidas da
   suíte completa do servidor, fluxos longos de integração já
   falharam por timing uma vez ou outra (a reexecução fica verde).
   Os testes usam bancos separados por arquivo para reduzir a
   interferência.
3. **Arte**: o jogo roda com os assets de teste procedurais; os
   pacotes de arte aprovados entram pelo catálogo quando o usuário
   validar a integração (regra do catálogo).
4. **Validação visual/manual**: login, painéis e responsividade
   foram verificados por build + testes das funções puras; o teste
   em navegador real com usuário é o próximo passo natural.
5. **PostgreSQL nesta VM**: instalado via apt (sem Docker); se a VM
   for substituída, `tools/setup-postgres.sh` repõe o serviço.

## Conclusão

Com as verificações acima, o projeto está **pronto para um teste
público fechado** (poucos jogadores, instância única, convidados
desligados em produção), com backup testado e processo de
atualização documentado. Não está declarado pronto para escala
além do medido.
