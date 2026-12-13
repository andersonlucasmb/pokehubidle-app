// Avaliação de preços (ideia do Radar de Mercado, feita do jeito do hub): taxa de venda do próprio jogo,
// veredito de anúncios de itens, valor da bolsa e do loot, valor de pokémon pelas vendas reais da Tabela de
// Preços, lucro de evoluir ou de Mega e o nível que conta no PvP. Sem Electron e sem rede, para dar para testar.
// O hub só LÊ: nada aqui compra, vende ou anuncia.

// ---------- taxa de venda do mercado (shared/taxa-mercado.mjs do jogo; estes são os valores de reserva) ----------
export const TAXA_OURO = 0.15;
export const TAXA_GEMAS_ITEM = 0.15;
// Pokémon vendido em gemas: taxa por faixa do valor, como o IR (13% até 500, 10% de 500 a 5.000, 7,5% acima).
export const FAIXAS_GEMAS_POKEMON = Object.freeze([
  { ate: 500, bp: 1300 },
  { ate: 5_000, bp: 1000 },
  { ate: Infinity, bp: 750 },
]);
export const PRECO_MINIMO = 2;

/** Quanto o jogo fica de taxa numa venda de `total` (moeda 'gold' ou 'orb'; tipo 'item' ou 'pokemon'). */
export function taxaDaVenda(total, moeda, tipo = 'item', mod = null) {
  const t = Math.floor(Number(total) || 0);
  if (t <= 0) return 0;
  if (moeda === 'orb' && typeof mod?.taxa?.taxaOrbDaVenda === 'function') return mod.taxa.taxaOrbDaVenda(t, tipo);
  if (moeda !== 'orb') return Math.min(t, Math.ceil(t * (Number(mod?.taxa?.TAXA_GOLD) || TAXA_OURO)));
  if (tipo !== 'pokemon') return Math.min(t, Math.ceil((t * 1500) / 10_000));
  let piso = 0;
  let bp = 0;
  for (const f of FAIXAS_GEMAS_POKEMON) {
    const teto = Math.min(t, f.ate);
    if (teto <= piso) break;
    bp += (teto - piso) * f.bp;
    piso = teto;
  }
  return Math.min(t, Math.ceil(bp / 10_000));
}
export const liquidoDaVenda = (total, moeda, tipo = 'item', mod = null) => {
  const t = Math.floor(Number(total) || 0);
  return t <= 0 ? 0 : t - taxaDaVenda(t, moeda, tipo, mod);
};

// ---------- veredito (escala do Radar; os cortes são os do hub, ditos na tela) ----------
export const VEREDITOS = Object.freeze([
  { id: 'excepcional', nome: 'EXCEPCIONAL', ate: 0.55, minRef: 30 },
  { id: 'otimo', nome: 'ÓTIMO', ate: 0.70 },
  { id: 'bom', nome: 'BOM', ate: 0.85 },
  { id: 'justo', nome: 'JUSTO', ate: 1.10 },
  { id: 'caro', nome: 'CARO', ate: Infinity },
]);
export const MIN_REFERENCIAS = 10;

/** Veredito pela razão preço / valor de mercado. Com poucas referências, no máximo BOM. */
export function vereditoDe(razao, referencias, { minRef = MIN_REFERENCIAS } = {}) {
  if (!(razao > 0)) return null;
  let v = VEREDITOS.find((x) => razao <= x.ate && (x.minRef == null || referencias >= x.minRef)) ?? VEREDITOS.at(-1);
  const poucas = referencias < minRef;
  if (poucas && VEREDITOS.indexOf(v) < 2) v = VEREDITOS[2];
  return { id: v.id, nome: v.nome, pct: Math.round((razao - 1) * 100), poucas };
}

// ---------- itens: anúncios avaliados ----------
const MOEDAS = [['Gold', 'gold', 'ouro'], ['Orb', 'orb', 'gemas']];

/**
 * Cada item anunciado (menor anúncio) contra a média do que foi vendido em 7 dias, com o lucro de comprar
 * e revender na média já sem a taxa. Fica de fora o piso (2) e item com menos de `minVendidos` vendas.
 */
/**
 * O menor anúncio de agora é "o preço de sempre"? Com leituras de pelo menos 1 h nas últimas 6 h, compara com a
 * mediana dos menores anúncios dessas leituras: se o de agora não está pelo menos 5% abaixo, não é oferta (é o preço
 * de mercado de agora, e a média de 7 dias está velha). `hist`: [[em, minOuro, minGemas], ...].
 */
export function precoDeSempre(hist, moeda, min, { agora = Date.now(), janelaMs = 6 * 3_600_000, minLeituras = 3, minSpanMs = 3_600_000 } = {}) {
  const i = moeda === 'orb' ? 2 : 1;
  const pts = (Array.isArray(hist) ? hist : []).filter((p) => agora - p[0] <= janelaMs && p[i] > PRECO_MINIMO);
  if (pts.length < minLeituras || pts.at(-1)[0] - pts[0][0] < minSpanMs) return { conhecido: false };
  const vals = pts.map((p) => p[i]).sort((a, b) => a - b);
  const mediana = vals[Math.floor(vals.length / 2)];
  return { conhecido: true, mediana, deSempre: min >= mediana * 0.95 };
}

export function avaliarAnuncios(linhas, { mod = null, limite = 0.85, minVendidos = 5, max = 25, historico = null, agora = Date.now() } = {}) {
  const saida = [];
  for (const l of linhas.values ? linhas.values() : linhas) {
    for (const [campo, moeda, nomeMoeda] of MOEDAS) {
      const min = l[`min${campo}`];
      const media = l[`media${campo}`];
      const vendidos = l[`vendidos${campo}`] ?? 0;
      if (min == null || min <= PRECO_MINIMO || !(media > 0) || vendidos < minVendidos) continue;
      const razao = min / media;
      if (razao > limite) continue;
      const lucroUn = liquidoDaVenda(Math.round(media), moeda, 'item', mod) - min;
      let veredito = vereditoDe(razao, vendidos);
      const ps = historico ? precoDeSempre(historico[l.itemId], moeda, min, { agora }) : { conhecido: false };
      // Preço de sempre: no máximo BOM e sem aviso (o Radar faz o mesmo quando há anúncios iguais e o preço vem caindo).
      if (ps.conhecido && ps.deSempre && (veredito.id === 'excepcional' || veredito.id === 'otimo')) veredito = { ...veredito, id: 'bom', nome: 'BOM' };
      saida.push({ itemId: l.itemId, moeda, nomeMoeda, min, media, vendidos, razao, veredito, lucroUn, lucroPct: lucroUn / min, historicoConhecido: ps.conhecido, deSempre: !!ps.deSempre, medianaRecente: ps.mediana ?? null });
    }
  }
  return saida.sort((a, b) => a.razao - b.razao).slice(0, max);
}

/** Ofertas que merecem aviso: ÓTIMO ou EXCEPCIONAL e com lucro de revenda depois da taxa. */
// Aviso só com histórico de leituras (1 h ou mais) e preço abaixo do de sempre: evita avisar o preço normal de agora.
export const ofertasParaAviso = (avaliados, max = 5) =>
  avaliados.filter((a) => (a.veredito?.id === 'otimo' || a.veredito?.id === 'excepcional') && a.lucroUn > 0 && a.historicoConhecido && !a.deSempre).slice(0, max);

/** Três preços para anunciar (como a extensão do Radar): vender rápido, preço de mercado e esperar. */
export function sugestoesDePreco({ menor = null, media = null } = {}) {
  if (!(media > 0)) return null;
  const mercado = Math.max(PRECO_MINIMO, Math.round(media));
  const rapido = Math.max(PRECO_MINIMO, Math.min(mercado, menor > PRECO_MINIMO ? menor - 1 : Math.round(media * 0.9)));
  const esperar = Math.max(mercado + 1, Math.round(media * 1.15));
  return { rapido, mercado, esperar };
}

// ---------- bolsa e loot ----------
const FORA_DA_BOLSA = new Set(['heal', 'revive']); // poções e revives são gasto da caça, não estoque para vender

/**
 * Valor de cada item da bolsa: o que o NPC paga (o jogo mostra "NPC paga" ao anunciar) e o que rende no
 * mercado já sem a taxa (pela média de venda de 7 dias). `itens`: { itemId: qtd }. `catalogo`: Map id → {nome, npc, categoria}.
 */
export function valorDaBolsa({ itens = {}, linhas = new Map(), catalogo = new Map(), mod = null, minVendidos = 5 }) {
  const lista = [];
  for (const [id, q] of Object.entries(itens ?? {})) {
    const itemId = Number(id);
    const qtd = Math.floor(Number(q) || 0);
    if (!(qtd > 0)) continue;
    const cat = catalogo.get(itemId) ?? {};
    if (FORA_DA_BOLSA.has(cat.categoria)) continue;
    const l = linhas.get(itemId) ?? null;
    const npc = Number(cat.npc) > 0 ? Number(cat.npc) : null;
    const ouroOk = l?.mediaGold > 0 && (l.vendidosGold ?? 0) >= minVendidos;
    const gemasOk = l?.mediaOrb > 0 && (l.vendidosOrb ?? 0) >= minVendidos;
    const mercadoOuro = ouroOk ? liquidoDaVenda(Math.round(l.mediaGold), 'gold', 'item', mod) : null;
    const mercadoGemas = gemasOk ? liquidoDaVenda(Math.round(l.mediaOrb), 'orb', 'item', mod) : null;
    if (npc == null && mercadoOuro == null && mercadoGemas == null) continue;
    const melhor = mercadoOuro != null && (npc == null || mercadoOuro > npc) ? 'mercado' : npc != null ? 'npc' : null;
    const unidade = melhor === 'mercado' ? mercadoOuro : npc;
    lista.push({
      itemId, nome: cat.nome ?? `Item ${itemId}`, qtd, npc, mercadoOuro, mercadoGemas, melhor,
      ganhoMercado: mercadoOuro != null && npc != null ? mercadoOuro - npc : null,
      total: unidade != null ? unidade * qtd : null,
      totalGemas: mercadoGemas != null ? mercadoGemas * qtd : null,
      precos: {
        ouro: ouroOk ? sugestoesDePreco({ menor: l.minGold, media: l.mediaGold }) : null,
        gemas: gemasOk ? sugestoesDePreco({ menor: l.minOrb, media: l.mediaOrb }) : null,
      },
    });
  }
  lista.sort((a, b) => (b.total ?? 0) - (a.total ?? 0));
  return {
    itens: lista,
    total: lista.reduce((t, x) => t + (x.total ?? 0), 0),
    totalGemas: lista.reduce((t, x) => t + (x.totalGemas ?? 0), 0),
    noNpc: lista.reduce((t, x) => t + (x.npc ?? 0) * x.qtd, 0),
  };
}

/** Loot que caiu nesta abertura (contado nos abates), pelo melhor destino, por hora. */
export function lootDaSessao({ drops = {}, horas = 0, linhas = new Map(), catalogo = new Map(), mod = null }) {
  // Drop que veio só com o nome ("n:<nome>"): acha o id pelo catálogo; sem id, fica de fora.
  const porNome = new Map([...catalogo.entries()].map(([id, i]) => [String(i.nome).toLowerCase(), id]));
  const itens = {};
  for (const [k, q] of Object.entries(drops ?? {})) {
    const id = k.startsWith('n:') ? porNome.get(k.slice(2).toLowerCase()) : Number(k);
    if (id) itens[id] = (itens[id] || 0) + (Number(q) || 0);
  }
  const b = valorDaBolsa({ itens, linhas, catalogo, mod });
  const h = horas > 0 ? horas : null;
  return {
    itens: b.itens.map((x) => ({ ...x, porHora: h ? x.qtd / h : null, totalH: h && x.total != null ? x.total / h : null })),
    total: b.total, totalH: h ? b.total / h : null,
    totalGemas: b.totalGemas, totalGemasH: h ? b.totalGemas / h : null,
  };
}

// ---------- pokémon: valor pelas vendas reais (Tabela de Preços do jogo, 30 dias) ----------
const DIA = 86_400_000;

/** Linhas da Tabela de Preços → amostras da espécie (só a espécie e o shiny pedidos). */
export function amostrasDaTabela(linhas, { speciesId, shiny = false, notaDe = () => null }) {
  const saida = [];
  for (const l of Array.isArray(linhas) ? linhas : []) {
    const f = l?.ficha;
    if (l?.tipo !== 'pokemon' || !f || Number(f.speciesId) !== Number(speciesId) || !!f.shiny !== !!shiny) continue;
    const preco = Number(l.bruto);
    if (!(preco > 0) || (l.moeda !== 'gold' && l.moeda !== 'orb')) continue;
    const nota = notaDe(f);
    // Z-Move e golpe em área: só quando a venda traz esses campos (hoje a Tabela de Preços não traz).
    const temExtras = ['tmElemental', 'tm_elemental', 'tmAoe', 'tm_aoe'].some((k) => k in f);
    const aoe = f.tmAoe ?? f.tm_aoe;
    const extras = temExtras ? { zmove: !!(f.tmElemental ?? f.tm_elemental), aoe: aoe === true || aoe === 'true' || aoe === 1 } : null;
    saida.push({ id: l.pokemonId ?? f.id ?? null, em: Number(l.em) || 0, preco, moeda: l.moeda, nota: Number.isFinite(nota) ? nota : null, nivel: Number(f.level) || null, potencia: Number(f.potencia) || 0, ...(extras ? { extras } : {}) });
  }
  return saida;
}

function medianaPonderada(pares) {
  const ord = pares.filter(([, w]) => w > 0).sort((a, b) => a[0] - b[0]);
  const total = ord.reduce((t, [, w]) => t + w, 0);
  if (!(total > 0)) return null;
  const quantil = (q) => {
    let acc = 0;
    for (const [v, w] of ord) { acc += w; if (acc >= total * q) return v; }
    return ord.at(-1)[0];
  };
  return { mediana: quantil(0.5), p25: quantil(0.25), p75: quantil(0.75) };
}

/**
 * Valor de mercado de um pokémon: mediana ponderada das vendas da mesma espécie e shiny, pesando nota
 * parecida, nível parecido e venda recente. Devolve, por moeda, o valor bruto, o líquido (sem a taxa do
 * jogo), a faixa típica (25% a 75%) e quantas vendas parecidas sustentam. Mais a raridade da nota.
 */
export function avaliarPokemon(pk, amostras, { agora = Date.now(), mod = null, minRef = 5 } = {}) {
  const nota = Number(pk?.nota);
  const nivel = Number(pk?.nivel ?? pk?.level) || null;
  if (!Number.isFinite(nota)) return null;
  const porMoeda = {};
  let comExtras = 0;
  for (const moeda of ['gold', 'orb']) {
    const pares = [];
    let parecidas = 0;
    for (const a of amostras) {
      if (a.moeda !== moeda || a.nota == null) continue;
      const dn = a.nota - nota;
      if (Math.abs(dn) > 1.5) continue;
      if (Math.abs(dn) <= 0.75) parecidas++;
      const wNota = Math.exp(-((dn / 0.6) ** 2));
      const wIdade = 0.5 ** (Math.max(0, agora - a.em) / (10 * DIA));
      const wNivel = nivel && a.nivel ? Math.exp(-Math.abs(Math.log(a.nivel / nivel))) : 0.5;
      // Venda que diz se tinha Z-Move ou AoE: a do mesmo jeito do seu pesa mais.
      const wExtras = a.extras && pk?.extras ? (a.extras.zmove === !!pk.extras.zmove ? 1 : 0.35) * (a.extras.aoe === !!pk.extras.aoe ? 1 : 0.35) : 1;
      if (a.extras) comExtras++;
      pares.push([a.preco, wNota * wIdade * wNivel * wExtras]);
    }
    const m = medianaPonderada(pares);
    if (!m) continue;
    const valor = Math.round(m.mediana);
    porMoeda[moeda] = { valor, liquido: liquidoDaVenda(valor, moeda, 'pokemon', mod), faixa: [Math.round(m.p25), Math.round(m.p75)], parecidas, poucas: parecidas < minRef };
  }
  const comNota = amostras.filter((a) => a.nota != null);
  const acima = comNota.filter((a) => a.nota >= nota).length;
  return {
    gold: porMoeda.gold ?? null,
    orb: porMoeda.orb ?? null,
    raridade: comNota.length >= 10 ? { topPct: Math.max(1, Math.round((acima / comNota.length) * 100)), vendas: comNota.length } : null,
    vendas: amostras.length,
    vendasComExtras: comExtras,
  };
}

/**
 * Evoluir ou fazer Mega compensa? Para cada destino: valor líquido do pokémon evoluído (mesmos IVs, nota
 * calculada na espécie nova) menos o líquido de vender como está e menos a pedra. `avaliar(especieId, pkNovo)`
 * devolve a avaliação do destino (ou null sem vendas); `precoPedra(nome)` o menor preço da pedra em ouro.
 */
export function opcoesDeEvolucao({ pk, atual, destinos = [], avaliar, precoPedra }) {
  const base = atual?.gold?.liquido ?? null;
  const saida = [];
  for (const d of destinos) {
    const av = avaliar(d.speciesId, d.pk);
    const pedra = d.pedra ? precoPedra(d.pedra) : 0;
    const nivelOk = !(d.nivel > 0) || (Number(pk?.nivel ?? pk?.level) || 0) >= d.nivel;
    const liquido = av?.gold?.liquido ?? null;
    saida.push({
      ...d, pk: undefined, valor: av?.gold ?? null, custoPedra: pedra, nivelOk,
      lucro: liquido != null && base != null && pedra != null ? liquido - base - pedra : null,
      semPreco: liquido == null ? 'sem vendas do destino' : pedra == null ? `sem preço da ${d.pedra}` : null,
    });
  }
  return saida.sort((a, b) => (b.lucro ?? -Infinity) - (a.lucro ?? -Infinity));
}

// ---------- PvP: o nível que conta (shared/ginasios.mjs e showdown.mjs do jogo; reserva com os mesmos números) ----------
export const ARENA_NIVEL_CHEIO = 150;
export const ARENA_EXPO_GINASIO = 0.45;
export const ARENA_EXPO_GUERRA = 0.20;
export const SHOWDOWN_NIVEL_CAP = 150;

function nivelDeArena(level, expoente) {
  const n = Math.max(1, Math.floor(Number(level) || 1));
  if (n <= ARENA_NIVEL_CHEIO) return n;
  return Math.max(ARENA_NIVEL_CHEIO, Math.round(ARENA_NIVEL_CHEIO * (n / ARENA_NIVEL_CHEIO) ** expoente));
}

/** Nível que conta em PvP ranqueado e ginásios, na Guerra de Guildas e no Showdown, e a força contra um Nv 150. */
export function nivelNoPvp(level, mod = null) {
  const g = mod?.ginasios;
  const ranqueado = typeof g?.nivelNoGinasio === 'function' ? g.nivelNoGinasio(level) : nivelDeArena(level, ARENA_EXPO_GINASIO);
  const guerra = typeof g?.nivelNaGuerra === 'function' ? g.nivelNaGuerra(level) : nivelDeArena(level, ARENA_EXPO_GUERRA);
  const showdown = Math.min(Math.max(1, Math.floor(Number(level) || 1)), SHOWDOWN_NIVEL_CAP);
  return { nivel: Math.floor(Number(level) || 1), ranqueado, guerra, showdown, forcaRanqueado: ranqueado / ARENA_NIVEL_CHEIO, forcaGuerra: guerra / ARENA_NIVEL_CHEIO };
}

/** Quanto o nível que conta sobe com +`passo` níveis reais (o retorno do XP gasto em cada pokémon do time). */
export function ganhoPorNiveis(level, passo = 100, mod = null) {
  const a = nivelNoPvp(level, mod);
  const b = nivelNoPvp(Number(level) + passo, mod);
  return { ranqueado: b.ranqueado - a.ranqueado, guerra: b.guerra - a.guerra };
}

// ---------- catálogo de itens (nome, categoria e o que o NPC paga), de todas as listas do welcome e do items.json ----------
export function catalogoDeItens(catalogos = {}) {
  const mapa = new Map();
  const visitar = (v, prof = 0) => {
    if (!v || typeof v !== 'object' || prof > 4) return;
    if (Array.isArray(v)) { v.forEach((x) => visitar(x, prof + 1)); return; }
    const id = Number(v.id ?? v.itemId);
    const nome = v.nome ?? v.name;
    if (Number.isFinite(id) && id > 0 && typeof nome === 'string') {
      const antes = mapa.get(id);
      const npc = Number(v.npcPrice) || 0;
      mapa.set(id, { nome: antes?.nome ?? nome, categoria: antes?.categoria || String(v.category ?? v.categoria ?? ''), npc: Math.max(npc, antes?.npc ?? 0) });
    } else for (const x of Object.values(v)) visitar(x, prof + 1);
  };
  visitar(catalogos.itens);
  return mapa;
}

// ---------- poções: qual sai mais barata para a vida que o seu pokémon perde por hora ----------
// Quanto cada poção cura (Wiki do jogo, "Os itens"). A Golden cura metade da vida máxima.
export const CURA_POCAO = Object.freeze({
  'Small Potion': 60, 'Great Potion': 150, 'Ultra Potion': 400, 'Hyper Potion': 1000, 'Ultimate Potion': 3000, 'Golden Potion': 'metade',
});
export function curaDaPocao(nome, maxHp) {
  const c = CURA_POCAO[nome];
  if (c === 'metade') return maxHp > 0 ? Math.floor(maxHp / 2) : null;
  return c ?? null;
}

/**
 * Pelo que foi gasto nesta abertura (vida curada por hora) e pela vida máxima do pokémon: quanto custaria por hora
 * com cada poção. A poção é usada quando a vida cai abaixo do limiar do automático do jogo; então ela cura no máximo
 * o que falta (1 − limiar) × vida máxima, e o resto da cura se perde. Também calcula com o limiar em 50%.
 * `usadas`: [{ nome, qtd, preco }]. `opcoes`: [{ id, nome, preco }] (poções da loja de ouro).
 */
export function custoDaCura({ usadas = [], horas = 0, maxHp = 0, limiar = 0.9, opcoes = [], limiarSugerido = 0.5 }) {
  if (!(horas > 0.25) || !(maxHp > 0)) return null;
  const hpH = usadas.reduce((t, u) => t + (curaDaPocao(u.nome, maxHp) ?? 0) * (Number(u.qtd) || 0), 0) / horas;
  if (!(hpH > 0)) return null;
  const lim = Math.min(0.99, Math.max(0.05, Number(limiar) || 0.9));
  const falta = (l) => Math.max(1, (1 - l) * maxHp);
  const linhas = opcoes.map((o) => {
    const cura = curaDaPocao(o.nome, maxHp);
    if (!cura || !(o.preco > 0)) return null;
    const efetiva = Math.min(cura, falta(lim));
    const efetivaSug = Math.min(cura, falta(limiarSugerido));
    return { id: o.id, nome: o.nome, preco: o.preco, cura, efetiva, usosH: hpH / efetiva, custoH: (hpH / efetiva) * o.preco, custoHSugerido: (hpH / efetivaSug) * o.preco };
  }).filter(Boolean).sort((a, b) => a.custoH - b.custoH);
  const atualH = usadas.reduce((t, u) => t + (Number(u.qtd) || 0) * (Number(u.preco) || 0), 0) / horas;
  const melhorSugerido = [...linhas].sort((a, b) => a.custoHSugerido - b.custoHSugerido)[0] ?? null;
  return { hpH, maxHp, limiar: lim, limiarSugerido, atualH, linhas, melhor: linhas[0] ?? null, melhorSugerido };
}
