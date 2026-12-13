// Livro-caixa das contas: o que entrou e o que saiu de ouro, gemas e diamantes, pelo que o hub vê.
// Sem Electron, para dar para testar.
//
// Entradas e saídas que o hub registra na hora em que acontecem (lançamentos): vendas no Mercado (o valor que
// o jogo diz que você recebeu, já sem a taxa), vendas ao NPC, compras no Mercado feitas pelo hub, compras na
// loja de ouro feitas pelo hub (só as que entraram no estoque) e diamantes recebidos (voto, Discord, compra).
// O ouro dos abates não vira lançamento: vem do histórico por dia, que o hub já anota.
// O que você gasta na tela do jogo (Loja, diárias de anúncio, banco) o hub não vê e fica de fora.
//
// Lucro realizado: cada venda no Mercado pode ser ligada à compra que o hub fez daquele mesmo pokémon ou item.
// O hub liga sozinho quando só uma compra em aberto tem o mesmo nome; senão, você escolhe na tela.

export const DIAS_GUARDADOS = 400;
export const MAX_LANCAMENTOS = 8000;
export const MOEDAS = ['ouro', 'gemas', 'diamantes'];

export const CATEGORIAS = {
  caca: { nome: 'Caça (ouro dos abates)', tipo: 'entrada' },
  vendaMercado: { nome: 'Vendas no Mercado', tipo: 'entrada' },
  vendaNpc: { nome: 'Vendas ao NPC', tipo: 'entrada' },
  diamantesVoto: { nome: 'Diamantes do voto', tipo: 'entrada' },
  diamantesDiscord: { nome: 'Diamantes do Discord', tipo: 'entrada' },
  diamantesComprados: { nome: 'Diamantes comprados', tipo: 'entrada' },
  diamantesAjuste: { nome: 'Ajuste de diamantes da equipe', tipo: 'ajuste' },
  compraMercado: { nome: 'Compras no Mercado', tipo: 'saida' },
  lojaOuro: { nome: 'Loja de ouro (poções, revives e bolas)', tipo: 'saida' },
};

const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0);
export const moedaDoJogo = (m) => (m === 'orb' || m === 'gemas' ? 'gemas' : m === 'diamantes' ? 'diamantes' : 'ouro');

/** Dia local (AAAA-MM-DD) de um instante. */
export const diaDe = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Nome que serve para ligar compra e venda: o começo da descrição, sem nível, quantidade e "Shiny". */
export function nomeParaLigar(descricao) {
  return String(descricao ?? '')
    .toLowerCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/^[^a-z0-9]*shiny\s+/, '')
    .replace(/\s(?:nivel|nv|lv|level)\.?\s*\d.*$/, '')
    .replace(/\d[\d.]*\s*[x×]\s*/g, '')
    .replace(/[x×]\s*\d[\d.]*/g, '')
    .replace(/[^a-z0-9' -]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Quantidade na descrição do jogo ("40× Cocoon Stone", "Cocoon Stone x40"); sem número, 1. */
export function qtdDaDescricao(descricao) {
  const s = String(descricao ?? '');
  const m = s.match(/(\d[\d.]*)\s*[x×]/i) ?? s.match(/[x×]\s*(\d[\d.]*)/i);
  const n = m ? Number(m[1].replace(/\./g, '')) : 1;
  return Number.isSafeInteger(n) && n > 0 ? n : 1;
}

export class LivroCaixa {
  constructor(salvo = {}, { agora = () => Date.now() } = {}) {
    this.agora = agora;
    this.lancamentos = (Array.isArray(salvo?.lancamentos) ? salvo.lancamentos : [])
      .filter((l) => l && Number.isFinite(l.em) && typeof l.nick === 'string' && CATEGORIAS[l.cat] && MOEDAS.includes(l.moeda))
      .slice(-MAX_LANCAMENTOS);
    this.seq = this.lancamentos.reduce((m, l) => Math.max(m, inteiro(l.id)), 0);
    // venda (id do lançamento) -> compra (id do lançamento) ou 0 (você disse que não veio de compra do hub)
    this.ligacoes = salvo?.ligacoes && typeof salvo.ligacoes === 'object' ? { ...salvo.ligacoes } : {};
  }

  /** Novo lançamento. `ref` evita lançar duas vezes a mesma coisa. Devolve o lançamento (ou o que já existia). */
  lancar({ nick, moeda, valor, cat, desc = '', ref = null, qtd = null, em = null }) {
    if (!nick || !CATEGORIAS[cat] || !MOEDAS.includes(moeda) || !inteiro(valor)) return null;
    if (ref) {
      const ja = this.lancamentos.find((l) => l.ref === ref);
      if (ja) return ja;
    }
    const l = { id: ++this.seq, em: em ?? this.agora(), nick: String(nick).slice(0, 40), moeda, valor: inteiro(valor), cat, desc: String(desc).slice(0, 100), ...(ref ? { ref: String(ref).slice(0, 80) } : {}), ...(qtd ? { qtd: inteiro(qtd) } : {}) };
    this.lancamentos.push(l);
    if (this.lancamentos.length > MAX_LANCAMENTOS) this.lancamentos.splice(0, this.lancamentos.length - MAX_LANCAMENTOS);
    if (cat === 'vendaMercado') this.ligarSozinho(l);
    return l;
  }

  podar(dias = DIAS_GUARDADOS) {
    const limite = this.agora() - dias * 86_400_000;
    const antes = this.lancamentos.length;
    this.lancamentos = this.lancamentos.filter((l) => l.em >= limite);
    const ids = new Set(this.lancamentos.map((l) => String(l.id)));
    for (const v of Object.keys(this.ligacoes)) if (!ids.has(v)) delete this.ligacoes[v];
    return antes - this.lancamentos.length;
  }

  // ---------- lucro realizado ----------
  compras(nick = null) {
    return this.lancamentos.filter((l) => l.cat === 'compraMercado' && (!nick || l.nick === nick));
  }

  vendas(nick = null) {
    return this.lancamentos.filter((l) => l.cat === 'vendaMercado' && (!nick || l.nick === nick));
  }

  // Compra ainda sem venda ligada (uma compra de pokémon liga com uma venda; uma compra de vários itens, com
  // vendas até somar a quantidade comprada).
  compraEmAberto(c) {
    const vendido = Object.entries(this.ligacoes).filter(([, cid]) => Number(cid) === c.id)
      .map(([vid]) => this.lancamentos.find((l) => l.id === Number(vid))).filter(Boolean)
      .reduce((s, v) => s + qtdDaDescricao(v.desc), 0);
    return vendido < (c.qtd || 1);
  }

  candidatas(venda) {
    const nome = nomeParaLigar(venda.desc);
    return this.compras(venda.nick).filter((c) => c.em <= venda.em && this.compraEmAberto(c))
      .map((c) => ({ c, mesmoNome: !!nome && nomeParaLigar(c.desc) === nome }));
  }

  ligarSozinho(venda) {
    const mesmas = this.candidatas(venda).filter((x) => x.mesmoNome);
    if (mesmas.length === 1) this.ligacoes[String(venda.id)] = mesmas[0].c.id;
  }

  /** Você liga (ou desliga, com compraId 0) uma venda a uma compra. */
  ligar(vendaId, compraId) {
    const v = this.lancamentos.find((l) => l.id === Number(vendaId) && l.cat === 'vendaMercado');
    if (!v) return false;
    if (Number(compraId) === 0) { this.ligacoes[String(v.id)] = 0; return true; }
    const c = this.lancamentos.find((l) => l.id === Number(compraId) && l.cat === 'compraMercado' && l.nick === v.nick);
    if (!c) return false;
    this.ligacoes[String(v.id)] = c.id;
    return true;
  }

  /**
   * Pares compra → venda, com o lucro na mesma moeda (comprou e vendeu em moedas diferentes: sem lucro, só os dois
   * valores). Compra de vários itens: o custo é proporcional à quantidade vendida.
   */
  lucroRealizado({ nick = null, desde = 0 } = {}) {
    const pares = [];
    const totais = { ouro: 0, gemas: 0 };
    for (const v of this.vendas(nick)) {
      if (v.em < desde) continue;
      const cid = this.ligacoes[String(v.id)];
      const c = cid ? this.lancamentos.find((l) => l.id === Number(cid)) : null;
      if (!c) continue;
      const qtdV = qtdDaDescricao(v.desc);
      const custo = Math.round(Math.abs(c.valor) * Math.min(1, qtdV / (c.qtd || 1)));
      const mesma = c.moeda === v.moeda;
      const lucro = mesma ? v.valor - custo : null;
      if (lucro != null) totais[v.moeda] += lucro;
      pares.push({ vendaId: v.id, compraId: c.id, nick: v.nick, desc: v.desc, compraDesc: c.desc, compradoEm: c.em, vendidoEm: v.em, custo, moedaCompra: c.moeda, recebido: v.valor, moedaVenda: v.moeda, lucro, dias: Math.max(0, Math.round((v.em - c.em) / 86_400_000)) });
    }
    const semLigar = this.vendas(nick).filter((v) => v.em >= desde && this.ligacoes[String(v.id)] == null)
      .map((v) => ({ id: v.id, nick: v.nick, desc: v.desc, em: v.em, valor: v.valor, moeda: v.moeda, opcoes: this.candidatas(v).map(({ c, mesmoNome }) => ({ id: c.id, desc: c.desc, em: c.em, valor: c.valor, moeda: c.moeda, mesmoNome })) }))
      .filter((v) => v.opcoes.length);
    return { pares: pares.sort((a, b) => b.vendidoEm - a.vendidoEm), totais, semLigar };
  }

  /**
   * Extrato de um período: entradas e saídas por moeda e por categoria, e o ouro por dia.
   *  ouroDaCaca: { 'AAAA-MM-DD': { nick: ouro } } (do histórico)
   */
  extrato({ nick = null, dias = 30, ouroDaCaca = {}, hoje = diaDe(this.agora()) } = {}) {
    const inicio = new Date(`${hoje}T00:00:00`);
    inicio.setDate(inicio.getDate() - (dias - 1));
    const desdeDia = diaDe(inicio.getTime());
    const desde = inicio.getTime();
    const doPeriodo = this.lancamentos.filter((l) => l.em >= desde && (!nick || l.nick === nick));
    const linhas = [...doPeriodo.map((l) => ({ ...l, dia: diaDe(l.em) }))];
    for (const [dia, contas] of Object.entries(ouroDaCaca ?? {})) {
      if (dia < desdeDia || dia > hoje) continue;
      for (const [n, ouro] of Object.entries(contas ?? {})) {
        if ((nick && n !== nick) || !(inteiro(ouro) > 0)) continue;
        linhas.push({ id: `caca:${dia}:${n}`, em: new Date(`${dia}T12:00:00`).getTime(), dia, nick: n, moeda: 'ouro', valor: inteiro(ouro), cat: 'caca', desc: 'Ouro dos abates no dia' });
      }
    }
    const porMoeda = Object.fromEntries(MOEDAS.map((m) => [m, { entradas: 0, saidas: 0, saldo: 0 }]));
    const porCat = new Map();
    const porDia = new Map();
    for (const l of linhas) {
      const pm = porMoeda[l.moeda];
      if (l.valor > 0) pm.entradas += l.valor; else pm.saidas += -l.valor;
      pm.saldo += l.valor;
      const k = `${l.cat}|${l.moeda}`;
      const c = porCat.get(k) ?? { cat: l.cat, nome: CATEGORIAS[l.cat].nome, tipo: CATEGORIAS[l.cat].tipo, moeda: l.moeda, total: 0, n: 0 };
      c.total += l.valor; c.n += 1;
      porCat.set(k, c);
      if (l.moeda === 'ouro') {
        const d = porDia.get(l.dia) ?? { dia: l.dia, entradas: 0, saidas: 0 };
        if (l.valor > 0) d.entradas += l.valor; else d.saidas += -l.valor;
        porDia.set(l.dia, d);
      }
    }
    const diasLista = [];
    for (let i = 0; i < dias; i++) {
      const d = new Date(inicio); d.setDate(d.getDate() + i);
      const dia = diaDe(d.getTime());
      diasLista.push(porDia.get(dia) ?? { dia, entradas: 0, saidas: 0 });
    }
    const diasComMovimento = diasLista.filter((d) => d.entradas || d.saidas).length;
    return {
      dias, desde: desdeDia, ate: hoje,
      porMoeda,
      porCategoria: [...porCat.values()].sort((a, b) => Math.abs(b.total) - Math.abs(a.total)),
      porDia: diasLista,
      mediaOuroPorDia: diasComMovimento ? Math.round(porMoeda.ouro.saldo / diasComMovimento) : null,
      diasComMovimento,
      lancamentos: linhas.filter((l) => l.cat !== 'caca').sort((a, b) => b.em - a.em).slice(0, 200),
      lucro: this.lucroRealizado({ nick, desde }),
    };
  }

  paraSalvar() {
    return { lancamentos: this.lancamentos, ligacoes: this.ligacoes };
  }
}
