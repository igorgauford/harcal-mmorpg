# Pets (Etapa 8)

## Catálogo externo de espécies (regra 8)

`server/data/pets.json` — carregado por `server/src/pets/catalog.ts`.
Cada espécie define: nome, sprite (id do catálogo do cliente),
raridade (`comum`/`raro`/`epico`/`lendario`), atributos-base
(ataque/defesa/velocidade), **passiva** aplicada ao dono
(`attack_bonus`/`defense_bonus`/`max_hp_bonus`) e **evolução**
opcional (`atLevel` → outra espécie). Espécies de teste: cachorro →
cachorro-guerreiro, gato → gato-sombra, pássaro → águia.

## Instâncias únicas e persistência

- Cada pet é uma **instância única** de um personagem (migration
  `003_pets.sql`: `character_pets` com espécie, nível, XP e flag
  `active`; índice único parcial garante **no máximo um ativo**).
- Aquisição: o item **Ovo Misterioso** (categoria `pet` no catálogo
  de itens) choca ao ser usado — a espécie sai por sorteio ponderado
  por raridade (regras puras em `server/src/pets/pets.ts`).
- Serviço: `server/src/pets/service.ts` (listar, criar, ativar em
  transação, ganhar XP com recálculo de nível e evolução).

## No mundo (servidor)

- Invocar/guardar: `PET_SUMMON {petId}` / `PET_DISMISS` — o
  servidor valida a **posse** antes de qualquer efeito.
- O pet ativo vira entidade sincronizada (`state.pets`) e **segue o
  dono** na simulação do servidor, com a mesma colisão do mundo e a
  velocidade da espécie; se ficar a mais de 400 px, reaparece ao
  lado do dono.
- **XP:** o pet ativo ganha o XP integral dos monstros que o dono
  mata; sobe de nível pela curva própria (50·L·(L+1)/2... na forma
  implementada: `totalXpForPetLevel(L) = 50·(L−1)·L/2`) e **evolui**
  ao atingir o marco da espécie — nome, sprite, passiva e nível são
  atualizados e persistidos.
- **Passiva:** enquanto ativo, o bônus da espécie entra nos
  atributos de combate do dono, calculados no servidor
  (`base + nível + equipamentos + passiva do pet`).
- Ao entrar na sala, o pet ativo é recarregado do banco e reaparece
  ao lado do dono; ao sair, a entidade é removida.

## Cliente

Pets interpolados e desenhados pelo asset do catálogo, com nome;
painel DOM de pets (`client/src/ui/PetsPanel.ts`) com invocar/guardar
a partir da lista privada `PETS_UPDATE`. Protocolo v6.
