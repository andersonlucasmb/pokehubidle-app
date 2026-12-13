// Monitor do mercado: lê o resumo de itens que a tela oficial pede ao abrir o mercado ({ t: 'market.itens' },
// só leitura) e compara com o que você observa. Resposta do servidor: { t: 'market', aba: 'itens',
// resumo: { itemId: { anuncios, minGold, minOrb } }, medias: { itemId: { gold: { media, unidades }, orb: {...} } } }.

export const INTERVALO_MIN = 5; // minutos entre leituras (no mínimo)
export const CONFIG_PADRAO = Object.freeze({ ativo: false, aCadaMin: 10, observados: [], ordemPk: 'nota', alertaPk: { ligado: false, ganhoOuro: null, ganhoGemas: null, notaFinal: null } });

// Aviso de pokémon da vitrine: ganho na revenda a partir de X (ouro ou gemas) ou nota na forma final a partir de N.
export function normalizarAlertaPk(a = {}) {
  const num = (v, max) => (v == null || v === '' || !(Number(v) > 0) ? null : Math.min(max, Math.floor(Number(v) * 100) / 100));
  return { ligado: a?.ligado === true, ganhoOuro: num(a?.ganhoOuro, 1e15), ganhoGemas: num(a?.ganhoGemas, 1e12), notaFinal: num(a?.notaFinal, 10) };
}

const inteiro = (v, min, max) => Math.min(max, Math.max(min, Math.floor(Number(v) || 0)));

export function normalizarConfig(c = {}) {
  const vistos = new Set();
  const observados = (Array.isArray(c.observados) ? c.observados : [])
    .filter((o) => Number.isInteger(Number(o?.itemId)) && Number(o.itemId) > 0 && !vistos.has(Number(o.itemId)) && vistos.add(Number(o.itemId)))
    .slice(0, 40)
    .map((o) => ({
      itemId: Number(o.itemId),
      nome: String(o.nome ?? '').slice(0, 60),
      alvoGold: o.alvoGold == null || o.alvoGold === '' ? null : inteiro(o.alvoGold, 0, 1e15),
      alvoOrb: o.alvoOrb == null || o.alvoOrb === '' ? null : inteiro(o.alvoOrb, 0, 1e12),
    }));
  // Ordem da lista de pokémon à venda: maior nota final, maior ganho em ouro ou maior ganho em gemas.
  const ordemPk = ['ouro', 'gemas'].includes(c.ordemPk) ? c.ordemPk : 'nota';
  return { ativo: !!c.ativo, aCadaMin: inteiro(c.aCadaMin ?? 10, INTERVALO_MIN, 240), observados, ordemPk, alertaPk: normalizarAlertaPk(c.alertaPk) };
}

/** Junta resumo e médias numa linha por item. */
export function linhasDoMercado(resumo = {}, medias = {}) {
  const ids = new Set([...Object.keys(resumo ?? {}), ...Object.keys(medias ?? {})].map(Number).filter(Number.isFinite));
  const linhas = new Map();
  for (const id of ids) {
    const r = resumo?.[id] ?? {};
    const m = medias?.[id] ?? {};
    linhas.set(id, {
      itemId: id,
      anuncios: Number(r.anuncios) || 0,
      minGold: r.anuncios && r.minGold != null ? Number(r.minGold) : null,
      minOrb: r.anuncios && r.minOrb != null ? Number(r.minOrb) : null,
      mediaGold: m.gold?.media != null ? Number(m.gold.media) : null,
      vendidosGold: Number(m.gold?.unidades) || 0,
      mediaOrb: m.orb?.media != null ? Number(m.orb.media) : null,
      vendidosOrb: Number(m.orb?.unidades) || 0,
    });
  }
  return linhas;
}

/** Itens anunciados bem abaixo da média vendida em 7 dias (com vendas suficientes para a média valer). */
// 2 é o preço mínimo de venda do mercado (confirmado no jogo em 25/11: pedras vendem no mínimo a 2), em ouro
// e em gemas, e quase todo item tem anúncio no piso. Esses anúncios ficam fora da lista de descontos e do
// "abaixo do alvo", e são contados à parte.
export const PRECO_PISO = 2;

export function descontos(linhas, { limite = 0.7, minVendidos = 10, max = 15, piso = PRECO_PISO } = {}) {
  const saida = [];
  for (const l of linhas.values()) {
    for (const moeda of ['Gold', 'Orb']) {
      const min = l[`min${moeda}`];
      const media = l[`media${moeda}`];
      if (min == null || min <= piso || !(media > 0) || l[`vendidos${moeda}`] < minVendidos) continue;
      const razao = min / media;
      if (razao <= limite) saida.push({ itemId: l.itemId, moeda: moeda === 'Gold' ? 'ouro' : 'gemas', min, media, razao, vendidos: l[`vendidos${moeda}`] });
    }
  }
  return saida.sort((a, b) => a.razao - b.razao).slice(0, max);
}

/** Quantos itens têm anúncio no preço piso (2), por moeda: mostrados à parte, sem chamar de desconto. */
export function anunciosNoPiso(linhas, piso = PRECO_PISO) {
  const r = { ouro: 0, gemas: 0 };
  for (const l of linhas.values()) {
    if (l.minGold != null && l.minGold <= piso) r.ouro++;
    if (l.minOrb != null && l.minOrb <= piso) r.gemas++;
  }
  return r;
}

/** Situação de um item observado: abaixo do alvo em ouro ou em gemas. */
export function situacaoObservado(o, linha) {
  if (!linha) return { semDados: true };
  // O piso (2) não conta como "abaixo do alvo": aparece como aviso à parte.
  const abaixoGold = o.alvoGold != null && linha.minGold != null && linha.minGold > PRECO_PISO && linha.minGold <= o.alvoGold;
  const abaixoOrb = o.alvoOrb != null && linha.minOrb != null && linha.minOrb > PRECO_PISO && linha.minOrb <= o.alvoOrb;
  const noPiso = (linha.minGold != null && linha.minGold <= PRECO_PISO) || (linha.minOrb != null && linha.minOrb <= PRECO_PISO);
  return { abaixoGold, abaixoOrb, abaixo: abaixoGold || abaixoOrb, noPiso };
}
