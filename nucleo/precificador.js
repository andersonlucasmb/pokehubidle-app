// Precificador (ideias do Precificador de Pokémon, feitas do jeito do hub): preço sugerido para anunciar os
// pokémon da conta pelas vendas reais da Tabela de Preços, tendência de preço por espécie, simulador de
// anúncio (taxa, diária e quanto você recebe) e o valor do Z-Move e do golpe em área (AoE) pelo preço do disco
// no Mercado. Sem Electron e sem rede. O hub só calcula: anunciar é sempre você, no jogo.
import { FAIXAS_GEMAS_POKEMON, PRECO_MINIMO, liquidoDaVenda, taxaDaVenda } from './avaliacao.js';

const DIA = 86_400_000;

// ---------- regras do anúncio (Termos de 03/12/2026, seção 13; o jogo manda os números atuais) ----------
// Anúncio de pokémon paga diária em Coins (ouro), à vista, de 1 a 30 dias, também no anúncio em Gemas.
// Os dias pagos não voltam se o pokémon for vendido ou o anúncio cancelado antes. Item não paga diária.
export const DIARIA_PADRAO = 100_000;
export const DIAS_MIN_PADRAO = 1;
export const DIAS_MAX_PADRAO = 30;
export function regrasDoAnuncio(m = null) {
  const n = (v, padrao, min, max) => (Number.isFinite(Number(v)) && Number(v) >= min && Number(v) <= max ? Math.floor(Number(v)) : padrao);
  const diasMin = n(m?.diasMin, DIAS_MIN_PADRAO, 1, 365);
  return { diaria: n(m?.taxaDiaria ?? m?.diaria, DIARIA_PADRAO, 0, 1e12), diasMin, diasMax: Math.max(diasMin, n(m?.diasMax, DIAS_MAX_PADRAO, 1, 365)) };
}

// Taxa por faixa (pokémon em Gemas), linha a linha, como a tela de anúncio do jogo.
export function faixasDaTaxa(total, mod = null) {
  if (typeof mod?.taxa?.faixasOrbDaVenda === 'function') return mod.taxa.faixasOrbDaVenda(total);
  const t = Math.max(0, Math.floor(Number(total) || 0));
  let piso = 0;
  let bp = 0;
  const faixas = FAIXAS_GEMAS_POKEMON.map((f) => {
    const base = Math.max(0, Math.min(t, f.ate) - piso);
    const linha = { de: piso, ate: Number.isFinite(f.ate) ? f.ate : null, pct: f.bp / 100, base, valor: (base * f.bp) / 10_000 };
    bp += base * f.bp;
    piso = f.ate;
    return linha;
  });
  return { faixas, soma: bp / 10_000, taxa: Math.min(t, Math.ceil(bp / 10_000)) };
}

/**
 * Simulador de anúncio. `preco` é o preço total do anúncio (para item: o preço de cada unidade × qtd).
 * Devolve a taxa do jogo, quanto você recebe, a diária (pokémon) e o resultado em ouro e em gemas.
 */
export function simularAnuncio({ tipo = 'pokemon', moeda = 'gold', preco = 0, qtd = 1, dias = 7, regras = null, mod = null } = {}) {
  const r = regrasDoAnuncio(regras);
  const pk = tipo === 'pokemon';
  const m = moeda === 'orb' ? 'orb' : 'gold';
  const q = pk ? 1 : Math.max(1, Math.min(1_000_000, Math.floor(Number(qtd) || 1)));
  const unit = Math.floor(Number(preco) || 0);
  const total = pk ? unit : unit * q;
  const d = pk ? Math.max(r.diasMin, Math.min(r.diasMax, Math.floor(Number(dias) || r.diasMin))) : 0;
  const minimo = PRECO_MINIMO;
  if (!(unit >= minimo)) return { ok: false, erro: `O preço mínimo do Mercado é ${minimo}.`, minimo, regras: r };
  if (!Number.isSafeInteger(total)) return { ok: false, erro: 'Preço grande demais.', minimo, regras: r };
  const taxa = taxaDaVenda(total, m, pk ? 'pokemon' : 'item', mod);
  const liquido = total - taxa;
  const diaria = pk ? { porDia: r.diaria, dias: d, total: r.diaria * d } : null;
  return {
    ok: true, tipo: pk ? 'pokemon' : 'item', moeda: m, qtd: q, unitario: unit, total, taxa, liquido,
    pctEfetivo: total > 0 ? (taxa / total) * 100 : 0,
    faixas: pk && m === 'orb' ? faixasDaTaxa(total, mod).faixas.filter((f) => f.base > 0) : null,
    diaria,
    // No anúncio em ouro, a diária sai do mesmo bolso; no anúncio em Gemas, ela é paga em ouro à parte.
    resultadoOuro: m === 'gold' ? liquido - (diaria?.total ?? 0) : -(diaria?.total ?? 0),
    resultadoGemas: m === 'orb' ? liquido : 0,
    minimo, regras: r,
  };
}

/**
 * O menor preço de anúncio que deixa pelo menos `liquido` na sua mão (depois da taxa do jogo). Para item,
 * o preço de cada unidade (o total é unidade × qtd). null: valor inválido.
 */
export function precoParaReceber({ liquido, tipo = 'pokemon', moeda = 'gold', qtd = 1, mod = null } = {}) {
  const alvo = Math.floor(Number(liquido) || 0);
  if (!(alvo > 0) || !Number.isSafeInteger(alvo * 4)) return null;
  const t = tipo === 'pokemon' ? 'pokemon' : 'item';
  const q = t === 'item' ? Math.max(1, Math.floor(Number(qtd) || 1)) : 1;
  const recebe = (u) => liquidoDaVenda(u * q, moeda, t, mod);
  let lo = PRECO_MINIMO;
  let hi = Math.max(lo, Math.ceil(alvo / q / 0.8) + 2);
  while (recebe(hi) < alvo) hi *= 2;
  while (lo < hi) {
    const meio = Math.floor((lo + hi) / 2);
    if (recebe(meio) >= alvo) hi = meio; else lo = meio + 1;
  }
  return lo;
}

// ---------- preço sugerido para anunciar ----------
/** Três preços a partir da avaliação de uma moeda: rápido (25%), sugerido (mediana) e alto (75%). */
export function sugestaoDeAnuncio(avMoeda, moeda, mod = null) {
  if (!avMoeda?.valor) return null;
  const [p25, p75] = avMoeda.faixa ?? [avMoeda.valor, avMoeda.valor];
  const linha = (preco) => ({ preco: Math.max(PRECO_MINIMO, Math.round(preco)), liquido: liquidoDaVenda(Math.max(PRECO_MINIMO, Math.round(preco)), moeda, 'pokemon', mod) });
  return { rapido: linha(Math.min(p25, avMoeda.valor)), sugerido: linha(avMoeda.valor), alto: linha(Math.max(p75, avMoeda.valor)), parecidas: avMoeda.parecidas, poucas: !!avMoeda.poucas };
}

// ---------- Z-Move e golpe em área ----------
export const NOME_DISCO_AOE = 'AoE TM Disk';
export const nomeDoDiscoZmove = (tipo) => (tipo ? `${String(tipo).charAt(0).toUpperCase()}${String(tipo).slice(1).toLowerCase()}-Type TM Disk` : null);
export function extrasDoPokemon(pk) {
  const el = pk?.tmElemental ?? pk?.tm_elemental ?? null;
  const aoe = pk?.tmAoe ?? pk?.tm_aoe;
  return { zmove: el ? String(el) : null, aoe: aoe === true || aoe === 'true' || aoe === 1 };
}
/**
 * As vendas da Tabela de Preços não dizem se o pokémon tinha Z-Move ou AoE. O hub soma o que custaria pôr
 * esses golpes num pokémon igual: o disco no Mercado (média de 7 dias; sem vendas, o menor anúncio).
 * `precoDoDisco(nome)` -> { gold, orb } (null = sem preço).
 */
export function valorDosExtras(extras, precoDoDisco) {
  const itens = [];
  if (extras?.zmove) itens.push({ golpe: `Z-Move ${extras.zmove}`, disco: nomeDoDiscoZmove(extras.zmove) });
  if (extras?.aoe) itens.push({ golpe: 'Golpe em área (AoE)', disco: NOME_DISCO_AOE });
  if (!itens.length) return null;
  let gold = 0;
  let orb = 0;
  let semGold = false;
  let semOrb = false;
  for (const i of itens) {
    const p = precoDoDisco(i.disco) ?? {};
    i.gold = p.gold > 0 ? p.gold : null;
    i.orb = p.orb > 0 ? p.orb : null;
    if (i.gold == null) semGold = true; else gold += i.gold;
    if (i.orb == null) semOrb = true; else orb += i.orb;
  }
  return { itens, gold: semGold ? null : gold, orb: semOrb ? null : orb };
}

// ---------- tendência de preço por espécie ----------
const mediana = (xs) => {
  const o = xs.filter(Number.isFinite).sort((a, b) => a - b);
  if (!o.length) return null;
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

/**
 * Tendência de uma espécie numa moeda, pelas vendas lidas (até 30 dias). O preço depende muito da nota,
 * então a comparação é entre pokémon de nota parecida: o hub ajusta o log do preço pela nota (reta pelos
 * mínimos quadrados) e compara os últimos 7 dias com os dias antes. Sem vendas que bastem: `poucas`.
 */
export function tendenciaDaEspecie(amostras, { moeda = 'gold', agora = Date.now(), minPorJanela = 3 } = {}) {
  const lista = (Array.isArray(amostras) ? amostras : []).filter((a) => a?.moeda === moeda && a.preco > 0 && a.em > 0 && agora - a.em <= 31 * DIA);
  const saida = { moeda, vendas: lista.length, porDia: null, spanDias: 0, tipico: null, variacao: null, recentes: 0, anteriores: 0, janela: null, semanas: [], poucas: true };
  if (!lista.length) return saida;
  const maisVelha = Math.min(...lista.map((a) => a.em));
  saida.spanDias = Math.max(1, Math.ceil((agora - maisVelha) / DIA));
  saida.porDia = lista.length / Math.max(1, Math.min(30, saida.spanDias));
  saida.tipico = Math.round(mediana(lista.map((a) => a.preco)));
  // Ajuste pela nota (só quando há notas diferentes o bastante): a inclinação do log do preço pela nota é
  // medida dentro de cada semana (para a própria tendência não entrar nela como se fosse efeito da nota).
  const comNota = lista.filter((a) => Number.isFinite(a.nota));
  let b = 0;
  if (comNota.length >= 5) {
    const grupos = new Map();
    for (const a of comNota) {
      const g = Math.min(4, Math.floor((agora - a.em) / (7 * DIA)));
      if (!grupos.has(g)) grupos.set(g, []);
      grupos.get(g).push(a);
    }
    let sxy = 0;
    let sxx = 0;
    for (const g of grupos.values()) {
      const mx = g.reduce((t, a) => t + a.nota, 0) / g.length;
      const my = g.reduce((t, a) => t + Math.log(a.preco), 0) / g.length;
      for (const a of g) { sxx += (a.nota - mx) ** 2; sxy += (a.nota - mx) * (Math.log(a.preco) - my); }
    }
    if (sxx > 0.25) b = sxy / sxx;
  }
  const notaRef = mediana(comNota.map((a) => a.nota));
  const residuo = (a) => Math.log(a.preco) - (Number.isFinite(a.nota) && b ? b * (a.nota - (notaRef ?? a.nota)) : 0);
  // Janelas: últimos 7 dias contra os dias antes; com menos de 10 dias lidos (espécie muito vendida, a
  // Tabela só deu os mais recentes), a metade mais recente das vendas contra a mais antiga.
  let recentes;
  let anteriores;
  if (saida.spanDias >= 10) {
    recentes = lista.filter((x) => agora - x.em <= 7 * DIA);
    anteriores = lista.filter((x) => agora - x.em > 7 * DIA);
    saida.janela = '7d';
  } else {
    const ord = [...lista].sort((x, y) => y.em - x.em);
    const meio = Math.floor(ord.length / 2);
    recentes = ord.slice(0, meio);
    anteriores = ord.slice(meio);
    saida.janela = 'metade';
  }
  saida.recentes = recentes.length;
  saida.anteriores = anteriores.length;
  if (recentes.length >= minPorJanela && anteriores.length >= minPorJanela) {
    const r = mediana(recentes.map(residuo));
    const p = mediana(anteriores.map(residuo));
    saida.variacao = (Math.exp(r - p) - 1) * 100;
    saida.poucas = false;
  }
  // Semanas (da mais antiga para a mais nova): o preço típico de um pokémon de nota parecida.
  for (let s = 3; s >= 0; s--) {
    const de = s === 3 ? 31 : (s + 1) * 7;
    const ate = s * 7;
    const sem = lista.filter((x) => agora - x.em <= de * DIA && agora - x.em > ate * DIA);
    const m = sem.length ? mediana(sem.map(residuo)) : null;
    saida.semanas.push({ ate, vendas: sem.length, preco: m == null ? null : Math.round(Math.exp(m)) });
  }
  saida.notaRef = notaRef;
  saida.ajustePorNota = !!b;
  return saida;
}
