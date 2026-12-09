# Interface (Etapa 11)

Toda a interface é DOM sobre o Canvas (motor próprio), em
componentes modulares em `client/src/ui/`. Nenhum componente decide
regras de jogo: eles exibem o estado do servidor e enviam
intenções; o backend valida tudo.

## Tela inicial (`ui/LoginScreen.ts`)

- Restaura a sessão salva (refresh token) e vai direto à seleção
  de personagens quando ela é válida.
- Login e cadastro por e-mail/senha (a senha nunca é guardada pelo
  componente; os tokens ficam no `AuthClient`).
- **Seleção de personagens**: lista com nível/aparência/mapa,
  botão Jogar e Excluir (exige digitar o nome exato, como o
  servidor exige no `confirmName`).
- **Criação**: nome validado pelas mesmas regras puras do servidor
  (`validateCharacterName` do shared) + aparência do catálogo
  (`APPEARANCE_CATALOG`). Ao criar, entra direto no mundo.
- **Convidado**: nome opcional (2–20 caracteres); sem nome, a cena
  gera um.
- A cena do mundo recebe a MESMA instância de `AuthClient` da tela
  inicial: o join da sala usa token + characterId, e a transferência
  por portal mantém a sessão autenticada.

## HUD

- Vida e XP em **barras** + números (nível, moedas, XP). A fração
  de XP é calculada **no servidor** (`xpProgress` no estado, a
  partir da curva configurável) — o cliente nunca recalcula a
  curva.
- Pontos de evolução com botões por atributo quando há saldo
  (o servidor valida).
- Zona atual, status e ajuda de teclas.

## Minimapa (`ui/Minimap.ts`)

Canvas de 168×168 com o mapa inteiro em projeção proporcional:
cores por tipo de tile (objetos têm prioridade), marcadores para o
jogador (amarelo), outros jogadores (branco), NPCs (laranja),
monstros (vermelho) e pets (azul). Atualiza ~6×/s. Funções de
cor/layout/projeção são puras e testadas.

## Menu de NPC (`ui/DialoguePanel.ts`)

Ao conversar (F), o diálogo validado pelo servidor abre num painel
com o nome e as falas do NPC e atalhos: **Loja** (só quando o NPC
tem loja — o atalho aparece quando o `SHOP_UPDATE` chega),
**Missões**, **Armazém** e **Fechar**. O menu fecha sozinho quando
o jogador se afasta mais de 120 px do NPC (ou o NPC some).

## Configurações (`ui/SettingsPanel.ts` + `systems/Settings.ts`)

- **Zoom da câmera (0,6×–2,5×) — SOMENTE aqui.** Nenhum gesto,
  pinça, roda do mouse ou atalho altera o zoom (regra do usuário);
  o `Camera` apenas aplica o valor.
- Mostrar/ocultar nomes, chat e minimapa.
- Persistidas no navegador (`localStorage`, chave
  `harcal:settings`), normalizadas com padrões seguros.
- Acesso pelo botão "⚙ Configurações" ou pela tecla **C**.

## Aparências

O estado sincronizado passou a incluir `appearance` (protocolo
v9): a cena desenha cada jogador com o asset do catálogo
correspondente à aparência persistida (`hero` → `char.hero`,
`npc_viajante` → `npc.viajante`, etc.).

## Responsividade

Media query até 760 px: minimapa menor, ajuda oculta, painéis
viram folhas inferiores com rolagem (máx. 48vh), chat mais compacto
e HUD limitado — sem cobrir o centro da área de jogo. Em telas
maiores, o minimapa ocupa o canto superior direito e os painéis da
direita começam abaixo dele.

## Teclas

WASD/setas ou joystick — andar · **F** conversar · **Espaço/J**
atacar · **G** pegar item · **I** inventário · **B** armazém ·
**M** missões · **O** social · **C** configurações · **Enter** chat.
