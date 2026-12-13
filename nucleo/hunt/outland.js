// Outland: os drops raros e o multiplicador de cada degrau (shared/outland-tiers.mjs do jogo).
// Por abate na Outland 1, sem bônus: Bronze Boss Token 1 em 10.000; Fragmento de Chave, de Shiny Stone e de
// Bicicleta e o Osso do Sacrifício, 1 em 250.000 cada. A Outland escolhida (até a que o nível do treinador
// libera) multiplica todos, e o Loot Boost multiplica por cima (novidade "As 40 Outlands" do jogo).

// A escada do jogo: [nível do treinador, multiplicador], Outland 1 a 40.
const ESCADA = [
  [150, 1], [500, 1.1], [750, 1.15], [1_000, 1.25], [1_250, 1.3],
  [1_500, 1.5], [1_800, 1.65], [2_000, 1.85], [2_250, 2], [2_500, 2.15],
  [3_000, 2.3], [3_250, 2.45], [3_500, 2.6], [4_000, 2.75], [5_000, 3],
  [6_000, 3.25], [7_000, 3.5], [8_000, 3.75], [10_000, 4], [11_000, 4.25],
  [12_000, 4.5], [14_000, 5], [15_000, 5.25], [17_000, 6], [19_000, 6.5],
  [21_000, 7], [24_000, 7.5], [28_000, 8], [32_000, 8.5], [36_000, 9],
  [38_000, 9.5], [40_000, 10], [41_000, 10.5], [43_000, 11], [45_000, 12],
  [48_000, 13], [52_000, 14], [58_000, 16], [60_000, 17], [65_000, 20],
];
export const TIERS_PADRAO = ESCADA.map(([nivel, mult], i) => ({ tier: 101 + i, numero: i + 1, rotulo: `Outland ${i + 1}`, nivel, mult }));
// Degraus antigos (1 a 8) que contas antigas ainda podem ter gravados.
const DEGRAU_ANTIGO = { 1: 150, 2: 1_000, 3: 2_000, 4: 4_000, 5: 8_000, 6: 16_000, 7: 24_000, 8: 36_000 };

export const CHANCES_PADRAO = { bossToken: 0.0001, fragChave: 0.000004, fragShiny: 0.000004, fragBicicleta: 0.000004, osso: 0.000004 };

function tiersValidos(lista) {
  const t = (Array.isArray(lista) ? lista : []).filter((x) => Number.isFinite(Number(x?.nivel)) && Number(x?.mult) > 0)
    .map((x, i) => ({ tier: Number(x.tier) || 101 + i, numero: Number(x.numero) || i + 1, rotulo: x.rotulo ?? `Outland ${Number(x.numero) || i + 1}`, nivel: Number(x.nivel), mult: Number(x.mult) }));
  return t.length ? t.sort((a, b) => a.nivel - b.nivel) : TIERS_PADRAO;
}

/** Hunt da Outland: a área do jogo, ou todos os selvagens com pokeId de Outland. */
export function ehHuntOutland(h, isOutlandPokeId = null) {
  if (!h) return false;
  if (h.area === 'outland' || h.regiao === 'outland') return true;
  return typeof isOutlandPokeId === 'function' && (h.especies ?? []).length > 0 && h.especies.every((e) => isOutlandPokeId(Number(e.pokeId)));
}

/**
 * A Outland da conta: a escolhida (se o nível do treinador ainda alcança; senão a melhor que alcança, como o
 * jogo faz), a máxima liberada e a próxima. Mais o Loot Boost da loja, se estiver valendo.
 */
export function infoOutland({ conta, cat = {}, agora = Date.now() }) {
  const tiers = tiersValidos(cat.outland?.tiers);
  const nivel = Number(conta?.level) || 0;
  const liberadas = tiers.filter((t) => nivel >= t.nivel);
  const maximo = liberadas.at(-1) ?? tiers[0];
  const bruto = Number(conta?.outlandTier);
  let escolhido = tiers.find((t) => t.tier === bruto) ?? null;
  if (!escolhido && DEGRAU_ANTIGO[bruto]) escolhido = [...tiers].reverse().find((t) => t.nivel <= DEGRAU_ANTIGO[bruto]) ?? null;
  if (!escolhido || nivel < escolhido.nivel) escolhido = maximo;
  const proximo = tiers.find((t) => t.nivel > nivel) ?? null;
  const ateLoot = Number(conta?.loja?.boosts?.loot) || 0;
  const tipoLoot = (Array.isArray(cat.tiposBoost) ? cat.tiposBoost : []).find((b) => b.chave === 'loot');
  const loot = agora < ateLoot ? { nome: tipoLoot?.nome ?? 'Loot Boost', mult: Number(tipoLoot?.mult) || 2, ate: ateLoot } : null;
  const o = cat.outland ?? {};
  const num = (v, p) => (Number(v) > 0 ? Number(v) : p);
  const base = {
    bossToken: num(o.chanceBossToken, CHANCES_PADRAO.bossToken),
    fragChave: num(o.fragChave, CHANCES_PADRAO.fragChave),
    fragShiny: num(o.fragShiny, CHANCES_PADRAO.fragShiny),
    fragBicicleta: num(o.fragBicicleta, CHANCES_PADRAO.fragBicicleta),
    osso: CHANCES_PADRAO.osso,
  };
  const mult = escolhido.mult * (loot?.mult ?? 1);
  const multMax = maximo.mult * (loot?.mult ?? 1);
  const chances = Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * mult]));
  return { nivel, escolhido, maximo, proximo, loot, base, mult, multMax, chances, podeSubir: maximo.tier !== escolhido.tier };
}

/** Drops raros por hora numa hunt da Outland, com a Outland e o Loot Boost da conta. */
export function rarosPorHora(abatesH, info) {
  const c = info.chances;
  const fragmentos = c.fragChave + c.fragShiny + c.fragBicicleta + c.osso;
  return {
    bossH: abatesH * c.bossToken,
    fragmentoH: abatesH * c.fragChave, // cada um dos três fragmentos e o osso têm a mesma chance
    raroH: abatesH * fragmentos, // qualquer um dos quatro
  };
}
