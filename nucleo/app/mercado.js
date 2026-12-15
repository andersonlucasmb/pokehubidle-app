// Mercado, compras e finanças do app: o que o hub do PC faz em app/principal.js (monitor do mercado,
// compra em quantidade, loja de ouro, registro de compras e livro-caixa), sem Electron.
//
// Regras de sempre: o mercado é só leitura; compra no Mercado só sai do seu toque em Confirmar (o
// Guardião só deixa passar com o clique autorizado, válido 15 s e uma vez); em Gemas, só com a opção
// ligada; diamantes nunca. Nada compra sozinho no Mercado.

import { CONFIG_PADRAO as MERCADO_PADRAO, PRECO_PISO, descontos, linhasDoMercado, normalizarConfig, situacaoObservado } from '../mercado.js';
import { ESPERA_COTACAO_MS, RegistroDeCompras, TEXTO_ESTADO, avisoDaCompra, ehContaSua, normalizarCotacao, pedidoDeCotacao, pedidoDoLote } from '../compras.js';
import { LivroCaixa, moedaDoJogo } from '../livro-caixa.js';
import { avaliarAnuncios, liquidoDaVenda, ofertasParaAviso } from '../avaliacao.js';
import { nomesDeItens } from '../icones-itens.js';
import { estoqueDe, opcoesDeCompra } from '../reabastecer.js';
import { precoParaReceber, simularAnuncio } from '../precificador.js';

export const CHAVES_MERCADO = Object.freeze({
  config: 'mercado/config.json',
  precos: 'mercado/precos.json',
  compras: 'mercado/compras.json',
  livro: 'financas/livro.json',
  prefs: 'prefs/compras.json',
});

const lerJson = async (armazem, chave, padrao) => {
  try {
    const c = await armazem.ler(chave);
    return c?.texto ? JSON.parse(c.texto) : padrao;
  } catch { return padrao; }
};

export class MercadoDoApp {
  constructor(ctl) {
    this.ctl = ctl;
    this.agora = ctl.agora;
    this.config = normalizarConfig(MERCADO_PADRAO);
    this.precos = { em: 0, linhas: [], historico: {}, minimos: {} };
    this.compras = new RegistroDeCompras([], { agora: this.agora });
    this.livro = new LivroCaixa({}, { agora: this.agora });
    this.gemas = false;
    this.pedidoEm = 0;
    this.cotacoes = new Map();
    this.seq = 0;
    this.pedeCodigo = new Set();
    this.mudou = { precos: false, compras: false, livro: false };
    this.ligarEventos();
  }

  get hub() { return this.ctl.hub; }
  log(t) { this.ctl.log(t); }

  async carregar() {
    const a = this.ctl.armazem;
    this.config = normalizarConfig(await lerJson(a, CHAVES_MERCADO.config, MERCADO_PADRAO));
    this.precos = { em: 0, linhas: [], historico: {}, minimos: {}, ...(await lerJson(a, CHAVES_MERCADO.precos, {})) };
    this.compras = new RegistroDeCompras(await lerJson(a, CHAVES_MERCADO.compras, []), { agora: this.agora });
    this.livro = new LivroCaixa(await lerJson(a, CHAVES_MERCADO.livro, {}), { agora: this.agora });
    this.gemas = (await lerJson(a, CHAVES_MERCADO.prefs, {}))?.gemas === true;
  }

  async gravar(qual) {
    const a = this.ctl.armazem;
    const dados = { config: this.config, precos: this.precos, compras: this.compras.paraSalvar(), livro: this.livro.paraSalvar(), prefs: { gemas: this.gemas } }[qual];
    try { await a.gravar(CHAVES_MERCADO[qual], JSON.stringify(dados)); } catch (e) { this.log(`Mercado: não gravou ${qual} (${e.message})`); }
  }

  async salvarPendentes() {
    for (const q of ['precos', 'compras', 'livro']) {
      if (!this.mudou[q]) continue;
      this.mudou[q] = false;
      await this.gravar(q);
    }
  }

  ligarEventos() {
    const h = this.hub;
    h.on('mercado', (e) => this.receberMercado(e));
    h.on('mercadoCotacao', (e) => this.receberCotacao(e));
    h.on('avisoJogo', ({ nick, chave }) => {
      const r = this.compras.aoAviso(nick, chave);
      if (r) { this.mudou.compras = true; this.log(`${nick}: compra no Mercado (${r.descricao}): ${TEXTO_ESTADO[r.estado]}${r.detalhe ? ` (${r.detalhe})` : ''}`); }
    });
    h.on('evento', ({ nick, evento }) => {
      if (['marketComprado', 'marketCompradoLote', 'mktSorteio', 'tfaPedir'].includes(evento?.k)) this.receberResultadoDeCompra(nick, evento);
      this.anotarNoLivro(nick, evento);
    });
  }

  // ---------- nomes dos itens ----------

  itensDoCatalogo() {
    const nicks = [...this.hub.sessoes.keys()];
    const com = nicks.find((n) => this.ctl.caca.catalogos(n)?.itens?.itensNossos);
    return this.ctl.caca.catalogos(com ?? nicks[0])?.itens ?? (this.ctl.caca.jogo?.itens ? { itensDoJogo: this.ctl.caca.jogo.itens } : {});
  }

  mapaDeNomes() {
    const itens = this.itensDoCatalogo();
    const chave = `${itens?.itensDoJogo?.length ?? 0}:${itens?.itensNossos?.length ?? 0}:${itens?.itensCompraveis?.length ?? 0}`;
    if (this.nomes?.de !== chave) this.nomes = { de: chave, mapa: nomesDeItens(itens) };
    return this.nomes.mapa;
  }

  nomeDoItem(id) { return this.mapaDeNomes().get(Number(id)) ?? null; }

  // Item que fica preso na conta quando é comprado (as pedras): não tem "ganho na revenda".
  presoNaCompra(id) {
    const prende = this.ctl.caca.jogo?.mod?.itemPreso?.categoriaPrendeItem;
    const lista = [...(this.itensDoCatalogo()?.itensDoJogo ?? []), ...(this.itensDoCatalogo()?.itensNossos ?? [])];
    const i = lista.find((x) => Number(x?.id ?? x?.itemId) === Number(id));
    const cat = i?.category ?? i?.categoria ?? null;
    return typeof prende === 'function' ? !!prende(cat) : cat === 'stone';
  }

  // ---------- monitor do mercado (só leitura) ----------

  contaParaLer() {
    return [...this.hub.sessoes.entries()].find(([, s]) => s.status === 'online')?.[0] ?? null;
  }

  pedir() {
    const nick = this.contaParaLer();
    if (!nick) return { ok: false, motivo: 'nenhuma conta online' };
    const d = this.hub.comando(nick, { t: 'market.itens' });
    this.pedidoEm = this.agora();
    return d;
  }

  atualizar() {
    if (this.agora() - this.pedidoEm < 30_000) return { ok: false, motivo: 'acabou de ler; espere uns segundos' };
    return this.pedir();
  }

  rodada() {
    if (this.config.ativo && !this.hub.guardiao.parado && this.agora() - this.pedidoEm >= this.config.aCadaMin * 60_000) {
      const d = this.pedir();
      if (!d.ok && this.ultimoMotivo !== d.motivo) this.log(`Mercado: leitura não saiu (${d.motivo})`);
      this.ultimoMotivo = d.ok ? null : d.motivo;
    }
    const mexidas = this.compras.vencer();
    if (mexidas.length) {
      this.mudou.compras = true;
      for (const r of mexidas) {
        this.log(`${r.nick}: compra no Mercado (${r.descricao}): sem resposta do jogo; confira no Mercado do jogo`);
        const aviso = avisoDaCompra(r);
        if (aviso) this.ctl.avisar(aviso);
      }
    }
    return this.salvarPendentes();
  }

  receberMercado({ resumo, medias, em }) {
    const quando = em ?? this.agora();
    if (quando - (this.precos.em || 0) < 30_000) return;
    const linhas = linhasDoMercado(resumo, medias);
    this.precos.em = quando;
    this.precos.linhas = [...linhas.values()];
    const minimos = (this.precos.minimos ??= {});
    for (const l of linhas.values()) {
      const h = (minimos[l.itemId] ??= []);
      h.push([quando, l.minGold, l.minOrb]);
      if (h.length > 80) h.splice(0, h.length - 80);
    }
    for (const o of this.config.observados) {
      const l = linhas.get(o.itemId);
      if (!l) continue;
      const h = (this.precos.historico[o.itemId] ??= []);
      h.push([quando, l.minGold, l.minOrb, l.anuncios]);
      if (h.length > 500) h.splice(0, h.length - 500);
    }
    this.mudou.precos = true;
    const abaixo = this.config.observados.filter((o) => situacaoObservado(o, linhas.get(o.itemId)).abaixo);
    this.log(`Mercado: preços lidos (${linhas.size} itens)${abaixo.length ? `; abaixo do seu alvo: ${abaixo.map((o) => o.nome).join(', ')}` : ''}`);
    this.ctl.emit('mercado', {});
  }

  revendaDoItem(l) {
    if (!l) return null;
    if (this.presoNaCompra(l.itemId)) return { ouro: null, gemas: null, preso: true };
    const mod = this.ctl.caca.jogo?.mod;
    const um = (min, media, vendidos, moeda) => (min != null && min > PRECO_PISO && media > 0 && vendidos >= 5 ? liquidoDaVenda(Math.round(media), moeda, 'item', mod) - min : null);
    return { ouro: um(l.minGold, l.mediaGold, l.vendidosGold, 'gold'), gemas: um(l.minOrb, l.mediaOrb, l.vendidosOrb, 'orb') };
  }

  avaliados() {
    const linhas = new Map((this.precos.linhas ?? []).map((l) => [l.itemId, l]));
    return avaliarAnuncios(linhas, { mod: this.ctl.caca.jogo?.mod, historico: this.precos.minimos, agora: this.agora() })
      .map((x) => (this.presoNaCompra(x.itemId) ? { ...x, lucroUn: null, lucroPct: null, preso: true } : x));
  }

  estado() {
    const nomes = this.mapaDeNomes();
    const linhas = new Map((this.precos.linhas ?? []).map((l) => [l.itemId, l]));
    const comNome = (x) => ({ ...x, nome: x.nome || nomes.get(x.itemId) || `Item ${x.itemId}` });
    return {
      ok: true,
      config: this.config,
      gemas: this.gemas,
      lidoEm: this.precos.em || null,
      observados: this.config.observados.map((o) => ({ ...comNome(o), linha: linhas.get(o.itemId) ?? null, ...situacaoObservado(o, linhas.get(o.itemId)), revenda: this.revendaDoItem(linhas.get(o.itemId)) })),
      descontos: descontos(linhas).map(comNome),
      avaliados: this.avaliados().map(comNome),
      catalogo: [...nomes.entries()].map(([itemId, nome]) => ({ itemId, nome })).sort((a, b) => a.nome.localeCompare(b.nome)),
    };
  }

  async salvarConfig(config) {
    const antes = this.config.ativo;
    this.config = normalizarConfig(config);
    const ficam = new Set(this.config.observados.map((o) => String(o.itemId)));
    for (const id of Object.keys(this.precos.historico ?? {})) if (!ficam.has(id)) delete this.precos.historico[id];
    await this.gravar('config');
    if (antes !== this.config.ativo) this.log(`Monitor do mercado ${this.config.ativo ? `ligado (a cada ${this.config.aCadaMin} min)` : 'desligado'}`);
    return this.estado();
  }

  async ligarGemas(sim) {
    this.gemas = !!sim;
    await this.gravar('prefs');
    this.log(`Compras em Gemas ${this.gemas ? 'liberadas' : 'desligadas'}`);
  }

  // Condições para o Vigia (aviso de item abaixo do alvo e de oferta muito boa).
  condicoes() {
    if (!this.config.ativo || this.agora() - (this.precos.em || 0) > 3 * this.config.aCadaMin * 60_000) return { mercadoAbaixo: [], mercadoOfertas: [] };
    const nomes = this.mapaDeNomes();
    const linhas = new Map((this.precos.linhas ?? []).map((l) => [l.itemId, l]));
    const mercadoAbaixo = this.config.observados.filter((o) => situacaoObservado(o, linhas.get(o.itemId)).abaixo).map((o) => {
      const l = linhas.get(o.itemId);
      const partes = [];
      if (o.alvoGold != null && l.minGold != null && l.minGold <= o.alvoGold) partes.push(`${l.minGold.toLocaleString('pt-BR')} de ouro (seu alvo: ${o.alvoGold.toLocaleString('pt-BR')})`);
      if (o.alvoOrb != null && l.minOrb != null && l.minOrb <= o.alvoOrb) partes.push(`${l.minOrb.toLocaleString('pt-BR')} gemas (seu alvo: ${o.alvoOrb.toLocaleString('pt-BR')})`);
      return { itemId: o.itemId, nome: o.nome || nomes.get(o.itemId) || `Item ${o.itemId}`, texto: `Menor anúncio: ${partes.join(' e ')}. A compra só sai com o seu toque em Confirmar, na aba Mercado.` };
    });
    const mercadoOfertas = ofertasParaAviso(this.avaliados()).map((o) => ({
      ...o, nome: nomes.get(o.itemId) || `Item ${o.itemId}`, veredito: o.veredito.nome, pct: Math.round(o.razao * 100),
      texto: `Menor anúncio ${o.min.toLocaleString('pt-BR')} ${o.nomeMoeda}; a média vendida em 7 dias é ${Math.round(o.media).toLocaleString('pt-BR')}. Revender na média rende +${o.lucroUn.toLocaleString('pt-BR')} por unidade já sem a taxa.`,
    }));
    return { mercadoAbaixo, mercadoOfertas };
  }

  // ---------- compras (só com o seu toque) ----------

  saldoDe(nick, moeda) {
    const c = this.hub.sessoes.get(nick)?.conta;
    return Math.floor(Number(moeda === 'orb' ? c?.orbs : c?.gold) || 0);
  }

  conferirConta(nick, { mercado = true } = {}) {
    const s = this.hub.sessoes.get(nick);
    if (!s) return 'conta desconhecida';
    if (s.status !== 'online') return 'a conta não está online (com a tela do jogo aberta, compre por lá)';
    if (this.hub.guardiao.parado) return 'Parar tudo está ligado';
    if (mercado && this.pedeCodigo.has(nick)) return 'esta conta pede o código de duas etapas para comprar no Mercado: compre em Ver o jogo';
    return null;
  }

  contexto() {
    const com = (r) => ({ ...r, estadoTexto: TEXTO_ESTADO[r.estado] ?? r.estado });
    return {
      ok: true,
      gemas: this.gemas,
      parado: this.hub.guardiao.parado,
      contas: [...this.hub.sessoes.values()].map((s) => ({ nick: s.nick, online: s.status === 'online', ouro: this.saldoDe(s.nick, 'gold'), gemas: this.saldoDe(s.nick, 'orb'), pedeCodigo: this.pedeCodigo.has(s.nick) })),
      historico: this.compras.daConta(null, 20).map(com),
    };
  }

  /** Pede o preço de um lote ao jogo (o jogo responde com o total e os vendedores). Não compra. */
  cotar(nick, { itemId, moeda, qtd } = {}) {
    const motivo = this.conferirConta(nick);
    if (motivo) return Promise.resolve({ ok: false, motivo });
    if (moeda === 'orb' && !this.gemas) return Promise.resolve({ ok: false, motivo: 'compra em Gemas desligada (ligue em Mercado > Compras em Gemas)' });
    const antes = this.cotacoes.get(nick);
    if (antes?.espera) return Promise.resolve({ ok: false, motivo: 'esperando o preço anterior' });
    if (antes?.pedidaEm && this.agora() - antes.pedidaEm < 2000) return Promise.resolve({ ok: false, motivo: 'espere 2 s entre um preço e outro' });
    const p = pedidoDeCotacao({ itemId, moeda, qtd, seq: ++this.seq });
    if (!p.ok) return Promise.resolve(p);
    const d = this.hub.comando(nick, p.msg);
    if (!d.ok) return Promise.resolve(d);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        const c = this.cotacoes.get(nick);
        if (c?.seq === p.msg.seq) this.cotacoes.set(nick, { ...c, espera: null });
        resolve({ ok: false, motivo: 'o jogo não respondeu o preço; tente de novo' });
      }, ESPERA_COTACAO_MS);
      this.cotacoes.set(nick, { seq: p.msg.seq, itemId: p.msg.itemId, moeda: p.msg.moeda, pedidaEm: this.agora(), cotacao: null, espera: { resolve, timer } });
    });
  }

  receberCotacao({ nick, cotacao }) {
    const c = this.cotacoes.get(nick);
    if (!c?.espera) return;
    const cot = normalizarCotacao(cotacao);
    if (cot.seq !== c.seq) return;
    clearTimeout(c.espera.timer);
    const guardada = { ...cot, recebidaEm: this.agora() };
    this.cotacoes.set(nick, { ...c, cotacao: guardada, espera: null });
    const minhas = [...this.hub.sessoes.keys()];
    c.espera.resolve({ ok: true, cotacao: {
      ...guardada, preso: this.presoNaCompra(cot.itemId), nome: this.nomeDoItem(cot.itemId) ?? `Item ${cot.itemId}`, saldo: this.saldoDe(nick, cot.moeda),
      daCasa: [...new Set(guardada.vendedores.filter((v) => ehContaSua(v.vendedor, minhas)).map((v) => v.vendedor))],
    } });
  }

  /** Compra o lote cotado. Só chame a partir do toque em Confirmar: é o que autoriza o Guardião. */
  comprarLote(nick, seq) {
    const motivo = this.conferirConta(nick);
    if (motivo) return { ok: false, motivo };
    const c = this.cotacoes.get(nick);
    if (!c?.cotacao || c.cotacao.seq !== Number(seq)) return { ok: false, motivo: 'peça o preço de novo' };
    const cot = c.cotacao;
    const p = pedidoDoLote(cot, { gemasLiberadas: this.gemas, saldo: this.saldoDe(nick, cot.moeda), agora: this.agora() });
    if (!p.ok) return p;
    this.hub.guardiao.autorizar(nick, 'market.comprarLote');
    const d = this.hub.comando(nick, p.msg);
    if (!d.ok) return d;
    this.cotacoes.delete(nick);
    const nome = this.nomeDoItem(cot.itemId) ?? `Item ${cot.itemId}`;
    const daCasa = cot.vendedores.some((v) => ehContaSua(v.vendedor, [...this.hub.sessoes.keys()]));
    const r = this.compras.anotar({ nick, tipo: 'lote', descricao: `${cot.qtd.toLocaleString('pt-BR')}× ${nome}`, moeda: cot.moeda, valor: cot.total, qtd: cot.qtd, itemId: cot.itemId, daCasa });
    this.mudou.compras = true;
    this.log(`${nick}: compra em quantidade no Mercado enviada: ${r.descricao} por até ${cot.total.toLocaleString('pt-BR')} ${cot.moeda === 'orb' ? 'gemas' : 'de ouro'}${daCasa ? ' (inclui anúncio de conta sua)' : ''}`);
    return { ok: true, registro: { ...r, estadoTexto: TEXTO_ESTADO[r.estado] ?? r.estado } };
  }

  receberResultadoDeCompra(nick, e) {
    if (e.k === 'tfaPedir' && e.acao === 'compra' && !this.pedeCodigo.has(nick)) {
      this.pedeCodigo.add(nick);
      this.log(`${nick}: o jogo pediu o código de duas etapas para comprar no Mercado; o app não mexe no código: compre em Ver o jogo`);
    }
    const r = this.compras.aoEvento(nick, e);
    if (!r) return;
    this.mudou.compras = true;
    if (['comprada', 'parcial'].includes(r.estado) && r.valor > 0) {
      this.lancar({ nick: r.nick, moeda: moedaDoJogo(r.moeda), valor: -r.valor, cat: 'compraMercado', desc: r.descricao, ref: `compra:${r.n}:${r.em}`, qtd: r.qtdComprada ?? r.qtd ?? 1 });
    }
    this.log(`${nick}: compra no Mercado (${r.descricao}): ${TEXTO_ESTADO[r.estado] ?? r.estado}${r.detalhe ? ` (${r.detalhe})` : ''}`);
    const aviso = avisoDaCompra(r);
    if (aviso) this.ctl.avisar(aviso);
  }

  /** Loja de ouro (poções, revives e bolas), com o seu toque. Não entra no limite do dia do reabastecer. */
  comprarNaLoja(nick, { kind, id, qtd } = {}) {
    const motivo = this.conferirConta(nick, { mercado: false });
    if (motivo) return { ok: false, motivo };
    const s = this.hub.sessoes.get(nick);
    const op = opcoesDeCompra(s.conta ?? {}, this.ctl.caca.catalogos(nick));
    const o = [...op.pocoes, ...op.revives, ...op.bolas].find((x) => x.kind === kind && x.id === Number(id));
    if (!o) return { ok: false, motivo: 'este item não está na loja de ouro' };
    const n = Math.floor(Number(qtd));
    if (!(n >= 1 && n <= 9999)) return { ok: false, motivo: 'de 1 a 9.999 por compra (o máximo da loja do jogo)' };
    const custo = n * o.preco;
    if (custo > this.saldoDe(nick, 'gold')) return { ok: false, motivo: `ouro insuficiente: custa ${custo.toLocaleString('pt-BR')}` };
    const pend = this.ctl.reabPendentes.get(nick) ?? new Map();
    this.ctl.reabPendentes.set(nick, pend);
    const chave = `${o.kind}:${o.id}`;
    if (pend.has(chave)) return { ok: false, motivo: 'a última compra deste item ainda está sendo conferida no estoque; espere 1 min' };
    const regra = { kind: o.kind, id: o.id, nome: o.nome };
    const d = this.hub.comando(nick, { t: 'shop.buy', kind: o.kind, id: o.id, qty: n });
    if (!d.ok) return d;
    const registro = { em: this.agora(), nick, nome: o.nome, qtd: n, custo, estoqueAntes: estoqueDe(regra, s.conta), confirmado: null, loja: true };
    // custo 0 na conferência: se não entrar, não mexe no gasto do dia do reabastecer.
    pend.set(chave, { regra, chave, qtd: n, custo: 0, estoqueAntes: registro.estoqueAntes, em: this.agora(), registro });
    this.ctl.reab.historico.unshift(registro);
    this.ctl.reab.historico.length = Math.min(this.ctl.reab.historico.length, 50);
    this.lancar({ nick, moeda: 'ouro', valor: -custo, cat: 'lojaOuro', desc: `${n.toLocaleString('pt-BR')}× ${o.nome}`, qtd: n });
    this.log(`${nick}: comprando ${n.toLocaleString('pt-BR')} ${o.nome} na loja por ${custo.toLocaleString('pt-BR')} de ouro (seu toque)`);
    return { ok: true, custo };
  }

  // ---------- finanças (livro-caixa) ----------

  lancar(l) {
    const r = this.livro.lancar(l);
    if (r) this.mudou.livro = true;
    return r;
  }

  anotarNoLivro(nick, e) {
    if (!e?.k) return;
    if (e.k === 'marketVendido' && Number(e.valor) > 0) this.lancar({ nick, moeda: moedaDoJogo(e.moeda), valor: Number(e.valor), cat: 'vendaMercado', desc: String(e.descricao ?? 'Venda') });
    else if (e.k === 'venda' && Number(e.ganho) > 0) this.lancar({ nick, moeda: 'ouro', valor: Number(e.ganho), cat: 'vendaNpc', desc: String(e.nome ?? 'Pokémon') });
    else if (e.k === 'votoCreditado' && Number(e.qtd) > 0) this.lancar({ nick, moeda: 'diamantes', valor: Number(e.qtd), cat: 'diamantesVoto', desc: 'Voto no IdleHub' });
    else if (e.k === 'diamantesCreditados' && Number(e.qtd)) this.lancar({ nick, moeda: 'diamantes', valor: Number(e.qtd), cat: e.metodo === 'admin' ? 'diamantesAjuste' : 'diamantesComprados', desc: e.metodo === 'admin' ? 'Ajuste da equipe do jogo' : 'Compra de diamantes' });
  }

  extrato(nick = null, dias = 7) {
    const d = [1, 7, 30, 90].includes(Number(dias)) ? Number(dias) : 7;
    const n = typeof nick === 'string' && this.hub.sessoes.has(nick) ? nick : null;
    // O ouro da caça de cada dia vem do Histórico (a mesma conta do hub).
    const ouroDaCaca = this.ctl.mais?.ouroDaCaca() ?? {};
    return { ok: true, contas: [...this.hub.sessoes.keys()], nick: n, ...this.livro.extrato({ nick: n, dias: d, ouroDaCaca }) };
  }

  /** Lucro realizado: você liga (ou desliga, com compraId 0) uma venda à compra do mesmo item. */
  ligarVenda(vendaId, compraId) {
    const ok = this.livro.ligar(vendaId, compraId);
    if (ok) { this.mudou.livro = true; this.salvarPendentes(); }
    return { ok };
  }

  // ---------- precificar (só calcula; anunciar é sempre você, no jogo) ----------

  simular({ tipo = 'item', moeda = 'gold', preco = 0, qtd = 1, dias = 7, receber = 0 } = {}) {
    const mod = this.ctl.caca.jogo?.mod;
    const t = tipo === 'pokemon' ? 'pokemon' : 'item';
    const m = moeda === 'orb' ? 'orb' : 'gold';
    const regras = [...this.hub.sessoes.values()].find((s) => s.regrasMercado)?.regrasMercado ?? null;
    const sim = simularAnuncio({ tipo: t, moeda: m, preco: Number(preco) || 0, qtd: Number(qtd) || 1, dias: Number(dias) || 7, regras, mod });
    const q = Math.max(1, Math.floor(Number(qtd) || 1));
    const unit = Number(receber) > 0 ? precoParaReceber({ liquido: Number(receber), tipo: t, moeda: m, qtd: q, mod }) : null;
    return { ...sim, paraReceber: unit != null ? { liquido: Math.floor(Number(receber)), preco: unit, total: t === 'item' ? unit * q : unit } : null };
  }
}
