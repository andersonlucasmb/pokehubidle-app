// Reabastecer sozinho: quando o estoque de um item fica abaixo do limite que você marcou, o hub compra
// a quantidade que você escolheu, na loja de ouro do jogo (o mesmo comando da tela oficial, passando
// pelo Guardião). Nunca usa diamantes. Para sempre que o ouro bater na reserva ou no limite do dia.
//
// Depois de cada compra o hub espera o estoque subir no estado do jogo; se não subir, a compra não
// valeu (ouro, loja fechada, servidor recusou) e, na segunda vez seguida, a regra é desligada.

export const MAX_POR_COMPRA = 9999; // o máximo que a tela oficial deixa comprar de uma vez
export const ESPERA_CONFIRMACAO_MS = 90_000;
export const FALHAS_PARA_DESLIGAR = 2;

export const CONFIG_PADRAO = Object.freeze({
  ativo: false,
  ouroMaxPorDia: 2_000_000,
  reservaOuro: 1_000_000,
  regras: [
    { kind: 'item', id: 200, nome: 'Small Potion', ligado: true, abaixoDe: 3000, comprar: 5000 },
    { kind: 'ball', id: 4, nome: 'Ultra Ball', ligado: true, abaixoDe: 1000, comprar: 2000 },
  ],
});

const inteiro = (v, min, max) => Math.min(max, Math.max(min, Math.floor(Number(v) || 0)));

/** Confere e limpa o que vem da tela antes de guardar. */
export function normalizarConfig(c = {}) {
  const base = CONFIG_PADRAO;
  const regras = (Array.isArray(c.regras) ? c.regras : base.regras)
    .filter((r) => (r.kind === 'item' || r.kind === 'ball') && Number.isInteger(Number(r.id)) && Number(r.id) > 0)
    .filter((r, i, lista) => lista.findIndex((x) => x.kind === r.kind && Number(x.id) === Number(r.id)) === i)
    .slice(0, 6)
    .map((r) => ({
      kind: r.kind, id: Number(r.id), nome: String(r.nome ?? '').slice(0, 40),
      ligado: !!r.ligado,
      abaixoDe: inteiro(r.abaixoDe, 0, 10_000_000),
      comprar: inteiro(r.comprar, 1, MAX_POR_COMPRA),
    }));
  return {
    ativo: !!c.ativo,
    // Contas em que o reabastecer roda (cada conta liga o seu; regras e limites valem para todas, o gasto do
    // dia é por conta). null = configuração antiga, de antes de haver mais contas: vale só para a principal.
    contas: Array.isArray(c.contas) ? [...new Set(c.contas.filter((n) => typeof n === 'string' && n).map((n) => n.slice(0, 40)))].slice(0, 4) : null,
    ouroMaxPorDia: inteiro(c.ouroMaxPorDia ?? base.ouroMaxPorDia, 0, 1e15),
    reservaOuro: inteiro(c.reservaOuro ?? base.reservaOuro, 0, 1e15),
    regras,
  };
}

// Poções e revives do Market (Wiki do jogo, "Os itens"): preço fixo em ouro e o que cada um faz.
// O catálogo do jogo nem sempre traz todos (a Golden Potion não vem nele) e, no Max Revive, traz um preço
// diferente: para os limites do dia o hub usa o MAIOR dos dois, para nunca gastar mais do que você marcou.
export const LOJA_WIKI = Object.freeze({
  'Small Potion': { preco: 50, efeito: '+60 HP' },
  'Great Potion': { preco: 150, efeito: '+150 HP' },
  'Ultra Potion': { preco: 400, efeito: '+400 HP' },
  'Hyper Potion': { preco: 800, efeito: '+1.000 HP' },
  'Ultimate Potion': { preco: 1500, efeito: '+3.000 HP' },
  'Golden Potion': { preco: 2500, efeito: 'cura 50% do HP máximo' },
  'Revive': { preco: 600, efeito: 'levanta com 10% do HP' },
  'Max Revive': { preco: 5000, efeito: 'levanta com 100% do HP' },
});

// id -> { nome, categoria, npcPrice } de todas as listas de itens do catálogo (guardado por catálogo).
const cacheItens = new WeakMap();
function itensDoCatalogo(catalogos = {}) {
  const raiz = catalogos.itens;
  if (!raiz || typeof raiz !== 'object') return new Map();
  if (cacheItens.has(raiz)) return cacheItens.get(raiz);
  const mapa = new Map();
  const visitar = (v, prof = 0) => {
    if (!v || typeof v !== 'object' || prof > 4) return;
    if (Array.isArray(v)) { v.forEach((x) => visitar(x, prof + 1)); return; }
    const id = Number(v.id ?? v.itemId);
    const nome = v.nome ?? v.name;
    if (Number.isFinite(id) && id > 0 && typeof nome === 'string') {
      const antes = mapa.get(id);
      const npc = Number(v.npcPrice) || 0;
      if (!antes || (!antes.npcPrice && npc)) mapa.set(id, { nome, categoria: String(v.category ?? v.categoria ?? ''), npcPrice: npc || antes?.npcPrice || 0 });
    } else for (const x of Object.values(v)) visitar(x, prof + 1);
  };
  visitar(raiz);
  cacheItens.set(raiz, mapa);
  return mapa;
}

function precoDoItem(info, nome) {
  const wiki = LOJA_WIKI[info?.nome ?? nome]?.preco ?? null;
  const cat = Number(info?.npcPrice) || null;
  return cat && wiki ? Math.max(cat, wiki) : cat ?? wiki;
}

/** Preço na loja de ouro: bolas pelo catálogo de bolas (priceGold); poções e revives pelo catálogo e pela Wiki. */
export function precoDe(regra, catalogos = {}) {
  if (regra.kind === 'ball') {
    const b = (catalogos.catalogoBolas ?? []).find((x) => Number(x.id) === regra.id);
    return b?.compravel === false ? null : Number(b?.priceGold) || null;
  }
  return precoDoItem(itensDoCatalogo(catalogos).get(Number(regra.id)), regra.nome);
}

/**
 * O que dá para escolher no reabastecer: bolas compráveis com ouro, poções e revives do Market.
 * Só entra item com preço conhecido (catálogo ou Wiki). Devolve { bolas, pocoes, revives }, cada um
 * [{ kind, id, nome, preco, efeito }] do mais barato para o mais caro.
 */
export function opcoesDeCompra(conta = {}, catalogos = {}) {
  const bolas = (catalogos.catalogoBolas ?? [])
    .filter((b) => b.compravel !== false && Number(b.priceGold) > 0)
    .map((b) => ({ kind: 'ball', id: Number(b.id), nome: b.nome ?? `Bola ${b.id}`, preco: Number(b.priceGold), efeito: Number(b.catchRate) ? `×${b.catchRate} na captura` : '' }));
  const itens = itensDoCatalogo(catalogos);
  const pocoes = [];
  const revives = [];
  for (const [id, info] of itens) {
    const wiki = LOJA_WIKI[info.nome];
    const ehLoja = wiki || /^(heal|revive)$/i.test(info.categoria);
    if (!ehLoja) continue;
    const preco = precoDoItem(info);
    if (!preco) continue;
    const o = { kind: 'item', id, nome: info.nome, preco, efeito: wiki?.efeito ?? '' };
    (/revive/i.test(`${info.categoria} ${info.nome}`) ? revives : pocoes).push(o);
  }
  const porPreco = (a, b) => a.preco - b.preco;
  return { bolas: bolas.sort(porPreco), pocoes: pocoes.sort(porPreco), revives: revives.sort(porPreco) };
}

/**
 * Regras vindas da tela: só ficam as de itens que a loja vende (o nome vem do catálogo, não da tela).
 * Sem catálogo carregado ainda, ficam as regras que já existiam (para não apagar nada por engano).
 */
export function validarRegras(regras, opcoes, anteriores = []) {
  const todas = [...(opcoes?.bolas ?? []), ...(opcoes?.pocoes ?? []), ...(opcoes?.revives ?? [])];
  const porChave = new Map(todas.map((o) => [`${o.kind}:${o.id}`, o]));
  const antes = new Set(anteriores.map((r) => `${r.kind}:${r.id}`));
  return regras.filter((r) => porChave.has(`${r.kind}:${r.id}`) || (!todas.length && antes.has(`${r.kind}:${r.id}`)))
    .map((r) => ({ ...r, nome: porChave.get(`${r.kind}:${r.id}`)?.nome ?? r.nome }));
}

export const estoqueDe = (regra, conta) => Number((regra.kind === 'ball' ? conta?.balls : conta?.items)?.[regra.id]) || 0;

/**
 * O que comprar agora. `pendentes`: Map chave -> compra ainda sem confirmação (não compra de novo).
 * Devolve { compras: [{ regra, chave, msg, qtd, custo, estoqueAntes }], avisos: [texto] }.
 */
export function planejar({ config, conta, catalogos, gastoHoje = 0, pendentes = new Map() }) {
  const compras = [];
  const avisos = [];
  if (!config?.ativo || !conta) return { compras, avisos };
  let ouro = Number(conta.gold) || 0;
  let restanteDia = Math.max(0, config.ouroMaxPorDia - gastoHoje);
  for (const regra of config.regras) {
    if (!regra.ligado) continue;
    const chave = `${regra.kind}:${regra.id}`;
    const estoque = estoqueDe(regra, conta);
    if (estoque >= regra.abaixoDe || pendentes.has(chave)) continue;
    const preco = precoDe(regra, catalogos);
    if (!preco) { avisos.push(`${regra.nome}: não achei o preço na loja de ouro`); continue; }
    let qtd = Math.min(MAX_POR_COMPRA, regra.comprar);
    qtd = Math.min(qtd, Math.floor(Math.max(0, ouro - config.reservaOuro) / preco));
    if (qtd < 1) { avisos.push(`${regra.nome}: o ouro está na reserva que você marcou`); continue; }
    qtd = Math.min(qtd, Math.floor(restanteDia / preco));
    if (qtd < 1) { avisos.push(`${regra.nome}: limite de ouro do dia atingido`); continue; }
    const custo = qtd * preco;
    ouro -= custo;
    restanteDia -= custo;
    compras.push({ regra, chave, qtd, custo, estoqueAntes: estoque, msg: { t: 'shop.buy', kind: regra.kind, id: regra.id, qty: qtd } });
  }
  return { compras, avisos };
}

/** Dia (horário local) para o limite de ouro por dia. */
export const diaDe = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Quanto o reabastecer vai precisar por dia no gasto de agora, contra o limite do dia.
 * `metricas`: { bolas, pocoes, revives } gastos na sessão; `horas`: horas online da sessão.
 * Só com pelo menos 30 min de medida. Devolve { porDia, porHora, itens: [{ nome, porHora, porDia }], limite,
 * gastoHoje, passa } ou null. `passa`: o gasto de um dia inteiro passa do limite (o estoque vai baixando).
 */
export function projecaoDoDia({ config, metricas = {}, horas = 0, catalogos = {}, gastoHoje = 0 }) {
  if (!config || !(horas >= 0.5)) return null;
  const itens = [];
  for (const regra of config.regras ?? []) {
    if (!regra.ligado) continue;
    const gasto = regra.kind === 'ball' ? metricas.bolas?.[regra.id] : (metricas.pocoes?.[regra.id] ?? metricas.revives?.[regra.id]);
    const preco = precoDe(regra, catalogos);
    if (!preco || !(Number(gasto) > 0)) continue;
    const porHora = (Number(gasto) / horas) * preco;
    itens.push({ nome: regra.nome, porHora, porDia: porHora * 24 });
  }
  if (!itens.length) return null;
  const porHora = itens.reduce((s, i) => s + i.porHora, 0);
  const porDia = porHora * 24;
  const limite = Number(config.ouroMaxPorDia) || 0;
  return { porDia, porHora, itens, limite, gastoHoje, passa: porDia > limite };
}
