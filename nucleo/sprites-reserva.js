// Ícones de reserva: quando o ícone do jogo não carrega (a folha de ícones não veio, a espécie não tem desenho
// na folha nem retrato no jogo), o hub usa o sprite do repositório público PokeAPI/sprites, pelo número da Pokédex.
// As imagens do jogo vêm sempre primeiro. Nada disto vai para o repositório do hub: o sprite é baixado enquanto o
// hub roda, só o do pokémon que faltou, e fica guardado em dados/.
import { LOOKTYPE_NORMAL_BASE, nomeBaseOutland } from './icones.js';

export const ORIGEM_RESERVA = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/';
export const DEX_MAX = 1025; // espécies nacionais com sprite no PokeAPI (Gen 1 a 9)
export const TAMANHO_MAX = 200_000; // um sprite tem ~1 KB; mais que isso não é o que esperamos
// Caminho no esquema hubimg://reserva/... e no disco.
export const CAMINHO_RESERVA = /^\/pokemon\/(shiny\/)?([1-9]\d{0,3})\.png$/;

export const dexValido = (d) => Number.isInteger(Number(d)) && Number(d) >= 1 && Number(d) <= DEX_MAX;

export function caminhoDaReserva({ dex, shiny = false } = {}) {
  return dexValido(dex) ? `/pokemon/${shiny ? 'shiny/' : ''}${Number(dex)}.png` : null;
}

// Caminho validado -> endereço no GitHub (o único lugar de onde o hub baixa a reserva).
export function urlDaReserva(caminho) {
  const m = CAMINHO_RESERVA.exec(String(caminho ?? ''));
  if (!m || !dexValido(m[2])) return null;
  return `${ORIGEM_RESERVA}${m[1] ? 'shiny/' : ''}${Number(m[2])}.png`;
}

// Confere a assinatura do PNG antes de guardar.
export function ehPng(b) {
  return !!b && b.length >= 8 && b.length <= TAMANHO_MAX && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b[4] === 0x0d && b[5] === 0x0a && b[6] === 0x1a && b[7] === 0x0a;
}

/**
 * looktype -> { dex, shiny } a partir do catálogo de espécies do jogo (Map pokeId -> espécie).
 * Normal: pokeId é o número da Pokédex. Variantes da Outland e cópias de Orre usam o desenho da espécie base
 * (como o jogo). Megas e formas especiais ficam de fora: o PokeAPI numera essas de outro jeito, e um desenho
 * errado é pior que a pokébola.
 */
export function mapaDaReserva(especies) {
  const lista = [...(especies?.values?.() ?? [])];
  const dexPorNome = new Map();
  for (const e of lista) {
    const p = Number(e?.pokeId);
    const nome = String(e?.name ?? e?.nome ?? '').toLowerCase();
    if (nome && dexValido(p) && !dexPorNome.has(nome)) dexPorNome.set(nome, p);
  }
  const mapa = new Map();
  const guardar = (lt, dex, shiny) => {
    const n = Number(lt);
    if (Number.isInteger(n) && n > 1 && !mapa.has(n)) mapa.set(n, { dex, shiny });
  };
  for (const e of lista) {
    const p = Number(e?.pokeId);
    const nome = String(e?.name ?? e?.nome ?? '').toLowerCase();
    let dex = dexValido(p) ? p : null;
    if (!dex && nome) {
      const base = nomeBaseOutland(nome)?.toLowerCase();
      dex = dexPorNome.get(base ?? '') ?? (p >= 13000 && p < 14000 ? dexPorNome.get(nome) : null) ?? null;
    }
    if (!dex) continue;
    guardar(e?.lookShiny, dex, true);
    guardar(e?.looktype, dex, false);
    if (dexValido(p)) guardar(LOOKTYPE_NORMAL_BASE + p, dex, false);
  }
  return mapa;
}

// Sem o catálogo, o looktype normal ainda diz a espécie (60000 + número).
export function reservaDoLooktype(lt, mapa = null) {
  const n = Number(lt);
  if (!Number.isInteger(n) || n <= 1) return null;
  const doMapa = mapa?.get?.(n);
  if (doMapa) return doMapa;
  const dex = n - LOOKTYPE_NORMAL_BASE;
  return dexValido(dex) ? { dex, shiny: false } : null;
}
