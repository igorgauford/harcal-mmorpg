# REGRAS PERMANENTES DE DESENVOLVIMENTO — MMORPG

Definidas pelo usuário (Igot) em 2026-12-09. Valem para **todas** as etapas do
projeto, incluindo as já em andamento. Em caso de conflito entre uma instrução
pontual e estas regras, estas regras prevalecem até o usuário alterá-las.

1. Nunca reescreva o projeto inteiro para implementar uma funcionalidade.
2. Nunca apague funcionalidades existentes sem autorização.
3. Não utilize dados fictícios como se fossem dados reais do servidor.
4. Toda funcionalidade multiplayer deve ser validada no backend.
5. Mantenha o código modular e reutilizável.
6. Não misture interface, lógica de jogo e comunicação de rede.
7. Não duplique sistemas que já existem.
8. Utilize configurações externas para monstros, itens, pets, bosses e mapas.
9. Documente arquivos, funções e alterações importantes.
10. Faça testes depois de cada implementação.
11. Corrija erros antes de começar a próxima fase.
12. Mantenha compatibilidade com os sistemas já implementados.
13. Utilize Git e faça commits por etapa concluída.
14. Nunca coloque senhas, chaves secretas ou credenciais no frontend.
15. Consulte a documentação atual das bibliotecas antes de implementar.
16. Não considere uma funcionalidade concluída apenas porque a interface está pronta.
17. Sempre apresente os arquivos modificados, testes executados e resultados.
18. Mantenha um documento de progresso atualizado.

**OBJETIVO:** desenvolver um MMORPG 2D online, expansível, seguro e com
arquitetura profissional.

## Como estas regras se aplicam na prática

- **Commits por etapa (regra 13):** ao concluir e verificar cada etapa, um
  commit Git com mensagem identificando a etapa (ex.: `etapa-2: motor visual`).
- **Progresso (regra 18):** `docs/PROGRESSO.md` é atualizado ao fim de cada
  etapa com o que foi feito, arquivos criados/modificados, testes executados
  e resultados, e pendências.
- **Configs externas (regra 8):** monstros, itens, pets, bosses e mapas vivem
  em arquivos de configuração/dados (JSON/TS de dados), nunca embutidos na
  lógica.
- **Backend manda (regra 4):** o cliente envia apenas intenções; posição,
  combate, drops, economia e qualquer estado persistente são decididos e
  validados pelo servidor.
- **Testes (regras 10 e 11):** nenhuma etapa é dada como concluída com
  build/teste quebrado; erros são corrigidos antes da etapa seguinte.
