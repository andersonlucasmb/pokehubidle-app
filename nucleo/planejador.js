// Planejador de nível: quanto XP falta e quando chega, para o treinador ou o pokémon.
//
// Curva do jogo (XP total para chegar ao nível n), achada nos números do próprio estado em 25/11:
// 50/3 · (n−1) · (n² − 5n + 12). Ajustada só com o Charizard (níveis 750 a 753), ela acertou exatamente o
// treinador nos níveis 803 e 804: a curva é a mesma para os dois. Nível 1 = 0 XP, nível 2 = 100 XP.

export function xpParaNivel(n) {
  const k = Math.floor(Number(n));
  if (!(k >= 1)) return 0;
  return Math.round((50 * (k - 1) * (k * k - 5 * k + 12)) / 3);
}

// Confere a curva contra o que o jogo mandou (começo e fim do nível atual). Se não bater, o hub não usa.
export function curvaConfere(nivel, xpNivel, xpProximo) {
  if (!(nivel >= 1) || xpNivel == null || xpProximo == null) return false;
  return xpParaNivel(nivel) === Number(xpNivel) && xpParaNivel(nivel + 1) === Number(xpProximo);
}

/**
 * Quando chega no nível alvo.
 *  xpAtual: XP total agora · nivelAlvo · xpH: ritmo agora (com os bônus ativos)
 *  bonus: [{ nome, mult, ate }] dos bônus que valem para quem sobe (os que têm fim mudam o ritmo quando acabam)
 * Devolve { xpFalta, horasRitmoAtual, horas, chegaEm, trechos: [{ ate, ritmo, nome }] }.
 */
export function planejarNivel({ xpAtual, nivelAlvo, xpH, bonus = [], agora = Date.now() }) {
  const alvo = xpParaNivel(nivelAlvo);
  const xpFalta = Math.max(0, alvo - Number(xpAtual || 0));
  if (xpFalta === 0) return { xpFalta: 0, horasRitmoAtual: 0, horas: 0, chegaEm: agora, trechos: [] };
  if (!(xpH > 0)) return { xpFalta, horasRitmoAtual: null, horas: null, chegaEm: null, trechos: [] };
  const fins = bonus.filter((b) => b.ate && b.ate > agora && b.mult > 1).sort((a, b) => a.ate - b.ate);
  let t = agora;
  let ritmo = xpH;
  let resta = xpFalta;
  const trechos = [];
  for (const b of fins) {
    const ganho = (ritmo * (b.ate - t)) / 3_600_000;
    if (ganho >= resta) break;
    resta -= ganho;
    t = b.ate;
    ritmo /= b.mult;
    trechos.push({ ate: b.ate, nome: b.nome, ritmo });
  }
  t += (resta / ritmo) * 3_600_000;
  return { xpFalta, horasRitmoAtual: xpFalta / xpH, horas: (t - agora) / 3_600_000, chegaEm: Math.round(t), trechos };
}

// ---------- XP Share da Equipe (update de 06/12/2026) ----------
// Os pokémon da equipe que não estão lutando (até 4: o 5º é o de batalha) recebem 5% do XP que o pokémon de
// batalha ganha, abate a abate, sem casa, item nem VIP. Segurando o Exp. Share da Loja, levam as duas
// fatias (10%). Quem está registrado num posto de casa fica só com a fatia da casa (25% a 100%), sem somar
// a da equipe. A fatia do item vem do módulo do jogo (shared/xp-share-held.mjs); a da equipe, das
// novidades do jogo.
export const XP_SHARE_EQUIPE = 0.05;

/**
 * Quem da equipe ganha XP pelo XP Share e com que fatia.
 * → [{ id, nome, looktypes, nivel, xp, xpNivel, xpProximo, fatia, item, naCasa }] (naCasa: fatia null, é a da casa)
 */
export function equipeComXpShare(conta, modHeld = null) {
  const pokemons = Array.isArray(conta?.pokemons) ? conta.pokemons : [];
  const naCasa = new Set((conta?.xpShare?.slots ?? []).map((s) => s?.id).filter((id) => id != null));
  const idItem = Number(modHeld?.XP_SHARE_HELD_ID ?? 70050);
  const fatiaItem = Number(modHeld?.XP_SHARE_HELD_PCT ?? 0.05);
  return pokemons
    .filter((p) => p.slot != null && p.id !== conta?.activeId)
    .sort((a, b) => Number(a.slot) - Number(b.slot))
    .slice(0, 4)
    .map((p) => {
      const casa = naCasa.has(p.id);
      const item = Number(p.heldItemId) === idItem;
      return {
        id: p.id, nome: p.nome ?? `#${p.speciesId}`,
        looktypes: [p.shiny ? p.lookShiny : null, p.looktype].map(Number).filter((x) => x > 1),
        nivel: Number(p.level), xp: Number(p.xp), xpNivel: p.xpNivel, xpProximo: p.xpProximo,
        item, naCasa: casa,
        fatia: casa ? null : XP_SHARE_EQUIPE + (item ? fatiaItem : 0),
      };
    });
}

// ---------- meta de ouro ----------
/**
 * Quando a conta chega a um valor de ouro, no ritmo de agora já descontado o gasto com poções, revives e bolas
 * (o mesmo "lucro por hora" da aba Poções e bolas). Só com pelo menos 15 min de medida nesta abertura do hub.
 *  ouroAgora · alvo · lucroH (ouro/h − gasto/h) · horasMedidas
 * Devolve { falta, lucroH, horas, chegaEm } ou { falta, motivo } quando não dá para prever.
 */
export function planejarOuro({ ouroAgora, alvo, lucroH, horasMedidas = 0, agora = Date.now() }) {
  const falta = Math.max(0, Math.round(Number(alvo) - Number(ouroAgora || 0)));
  if (!(Number(alvo) > 0)) return { falta: null, motivo: 'digite quanto ouro quer ter' };
  if (falta === 0) return { falta: 0, lucroH, horas: 0, chegaEm: agora };
  if (!(horasMedidas >= 0.25)) return { falta, motivo: 'precisa de 15 min de caça medidos nesta abertura do hub' };
  if (!(lucroH > 0)) return { falta, lucroH, motivo: 'no ritmo de agora o gasto é maior que o ouro da caça: a meta não chega' };
  const horas = falta / lucroH;
  return { falta, lucroH, horas, chegaEm: Math.round(agora + horas * 3_600_000) };
}

/**
 * Quanto um boost de XP encurta a subida (só conta; o hub nunca compra boost). Os bônus de XP do jogo somam:
 * com o multiplicador de agora `mult` (1,8 = +80%), um boost de +`pct`% vira mult + pct/100.
 */
export function horasComBoost(horas, mult, pct) {
  const h = Number(horas);
  const p = Number(pct);
  if (!(h > 0) || !(p > 0)) return null;
  const m = Number(mult) > 0 ? Number(mult) : 1;
  return (h * m) / (m + p / 100);
}
