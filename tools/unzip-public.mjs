// ============================================================
// unzip-public.mjs — descompacta client-public.zip na raiz do repo.
//
// Por que existe: os 485+ arquivos binários de `client/public`
// (sprites, mapas, catálogos — ~2,4 MB de PNG/JSON) não sobem pro
// GitHub pelo canal de texto (conector, só UTF-8). Eles viajam num
// ZIP único versionado (`client-public.zip`, na raiz) e o build do
// Render roda este script logo após o `npm install`:
//
//   npm install && node tools/unzip-public.mjs && npm run build
//
// Sem NENHUMA dependência externa: lê o ZIP com o `node:zlib`
// (inflateRaw) e o `node:fs`. Suporta entradas "stored" (0) e
// "deflated" (8), confere tamanho e CRC32 de cada arquivo e
// recusa caminhos que escapem da raiz do repositório (zip-slip).
//
// Uso local (regenerar a árvore a partir do zip):
//   node tools/unzip-public.mjs
// ============================================================

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { inflateRawSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const zipPath = path.join(repoRoot, 'client-public.zip');

// --- CRC32 (tabela padrão IEEE) para conferir a integridade ---
const CRC_TABLE = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

// --- Localiza o End Of Central Directory (assinatura 0x06054b50) ---
function findEocd(buf) {
  const min = Math.max(0, buf.length - 22 - 0xffff);
  for (let i = buf.length - 22; i >= min; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) return i;
  }
  throw new Error('client-public.zip: End Of Central Directory não encontrado (arquivo corrompido?)');
}

function main() {
  const zip = readFileSync(zipPath);
  const eocd = findEocd(zip);
  const totalEntries = zip.readUInt16LE(eocd + 10);
  let offset = zip.readUInt32LE(eocd + 16); // início do diretório central

  let extracted = 0;
  for (let n = 0; n < totalEntries; n++) {
    if (zip.readUInt32LE(offset) !== 0x02014b50) {
      throw new Error(`client-public.zip: diretório central inválido na entrada ${n}`);
    }
    const method = zip.readUInt16LE(offset + 10);
    const expectedCrc = zip.readUInt32LE(offset + 16);
    const compressedSize = zip.readUInt32LE(offset + 20);
    const uncompressedSize = zip.readUInt32LE(offset + 24);
    const nameLen = zip.readUInt16LE(offset + 28);
    const extraLen = zip.readUInt16LE(offset + 30);
    const commentLen = zip.readUInt16LE(offset + 32);
    const localOffset = zip.readUInt32LE(offset + 42);
    const name = zip.toString('utf8', offset + 46, offset + 46 + nameLen);
    offset += 46 + nameLen + extraLen + commentLen;

    if (name.endsWith('/')) {
      mkdirSync(path.join(repoRoot, name), { recursive: true });
      continue;
    }

    // Cabeçalho local: os dados começam depois dele (nome/extra locais
    // podem diferir dos do diretório central — usa-se os locais).
    if (zip.readUInt32LE(localOffset) !== 0x04034b50) {
      throw new Error(`client-public.zip: cabeçalho local inválido para ${name}`);
    }
    const localNameLen = zip.readUInt16LE(localOffset + 26);
    const localExtraLen = zip.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const raw = zip.subarray(dataStart, dataStart + compressedSize);

    let data;
    if (method === 0) {
      data = Buffer.from(raw);
    } else if (method === 8) {
      data = inflateRawSync(raw);
    } else {
      throw new Error(`client-public.zip: método de compressão ${method} não suportado (${name})`);
    }

    if (data.length !== uncompressedSize) {
      throw new Error(`client-public.zip: tamanho divergente em ${name} (${data.length} != ${uncompressedSize})`);
    }
    if (crc32(data) !== expectedCrc) {
      throw new Error(`client-public.zip: CRC32 divergente em ${name} (arquivo corrompido)`);
    }

    const dest = path.resolve(repoRoot, name);
    if (!dest.startsWith(repoRoot + path.sep)) {
      throw new Error(`client-public.zip: caminho fora da raiz recusado: ${name}`);
    }
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    extracted++;
  }

  console.log(`unzip-public: ${extracted} arquivos extraídos de client-public.zip para ${repoRoot}`);
}

main();
