import { pool } from "../database/pool";
import { petLevelForXp, resolveSpecies } from "./pets";
import { logger } from "../logger";

/**
 * Persistência de pets (Etapa 8) — PostgreSQL.
 * Cada pet é uma instância única de um personagem; no máximo um
 * ativo por vez (invocado). Evolução é resolvida ao ganhar XP.
 */
export interface PetInstance {
  id: string;
  characterId: string;
  speciesId: string;
  level: number;
  xp: number;
  active: boolean;
}

interface PetRow {
  id: string;
  character_id: string;
  species_id: string;
  level: number;
  xp: number;
  active: boolean;
}

function toInstance(row: PetRow): PetInstance {
  return {
    id: row.id,
    characterId: row.character_id,
    speciesId: row.species_id,
    level: row.level,
    xp: row.xp,
    active: row.active,
  };
}

/** Todos os pets de um personagem. */
export async function listPets(characterId: string): Promise<PetInstance[]> {
  const { rows } = await pool.query<PetRow>(
    "SELECT * FROM character_pets WHERE character_id = $1 ORDER BY created_at ASC",
    [characterId],
  );
  return rows.map(toInstance);
}

/** Cria um pet novo (ex.: ovo chocado) para o personagem. */
export async function createPet(
  characterId: string,
  speciesId: string,
): Promise<PetInstance> {
  const { rows } = await pool.query<PetRow>(
    `INSERT INTO character_pets (character_id, species_id)
     VALUES ($1, $2) RETURNING *`,
    [characterId, speciesId],
  );
  return toInstance(rows[0]!);
}

/**
 * Define qual pet está ativo (invocado). `petId` null = guardar
 * todos. Transação: desativa os demais e ativa o escolhido.
 */
export async function setActivePet(
  characterId: string,
  petId: string | null,
): Promise<PetInstance[]> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query(
      "UPDATE character_pets SET active = false, updated_at = now() WHERE character_id = $1",
      [characterId],
    );
    if (petId) {
      const { rowCount } = await client.query(
        "UPDATE character_pets SET active = true, updated_at = now() WHERE character_id = $1 AND id = $2",
        [characterId, petId],
      );
      if (!rowCount) throw new Error("Pet não pertence ao personagem");
    }
    await client.query("COMMIT");
  } catch (err) {
    await client.query("ROLLBACK");
    throw err;
  } finally {
    client.release();
  }
  return listPets(characterId);
}

/**
 * Adiciona XP a um pet: recalcula nível e resolve evolução.
 * Devolve a instância atualizada.
 */
export async function addPetXp(petId: string, gain: number): Promise<PetInstance | null> {
  const { rows } = await pool.query<PetRow>(
    "SELECT * FROM character_pets WHERE id = $1",
    [petId],
  );
  const pet = rows[0] ? toInstance(rows[0]) : null;
  if (!pet) return null;
  const xp = pet.xp + gain;
  const level = petLevelForXp(xp);
  const speciesId = resolveSpecies(pet.speciesId, level);
  if (speciesId !== pet.speciesId) {
    logger.info(
      { petId, de: pet.speciesId, para: speciesId, nivel: level },
      "Pet evoluiu",
    );
  }
  const { rows: updated } = await pool.query<PetRow>(
    `UPDATE character_pets SET xp = $2, level = $3, species_id = $4, updated_at = now()
      WHERE id = $1 RETURNING *`,
    [petId, xp, level, speciesId],
  );
  return updated[0] ? toInstance(updated[0]) : null;
}
