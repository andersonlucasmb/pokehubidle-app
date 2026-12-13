// Compras pelo hub: no Mercado da Comunidade (um anúncio, ou "Comprar em quantidade" de um item) e na loja de
// ouro do jogo (poções, revives e pokébolas). Sem Electron, para dar para testar.
//
// Regras que valem para todas: cada compra sai só do seu clique na tela do hub (o Guardião confere), com os
// mesmos pedidos da tela oficial; o hub nunca compra sozinho no Mercado. Em Gemas, só com a opção ligada nas
// Preferências. O anúncio em retenção (os 2 min depois de anunciar ou mudar o preço) não é comprado: o botão
// espera o contador zerar, como na tela do jogo. Se a conta pede o código de duas etapas para comprar no RMT,
// o hub não mexe no código: a compra termina na janela do jogo.

export const MAX_QTD_LOTE = 1_000_000; // o teto do "Comprar em quantidade" do jogo
export const VALIDADE_COTACAO_MS = 60_000; // depois disso, peça o preço de novo
export const ESPERA_COTACAO_MS = 8_000;
export const ESPERA_RESULTADO_MS = 60_000; // sem resposta do jogo nesse tempo, a compra fica "sem resposta"
export const MAX_REGISTROS = 80;

const inteiro = (v) => (Number.isFinite(Number(v)) ? Math.floor(Number(v)) : 0);
export const nomeDaMoeda = (m, n = 2) => (m === 'orb' ? (n === 1 ? 'gema' : 'gemas') : 'ouro');

/** O vendedor é uma das suas contas? Comprar de si mesmo pelo Mercado é permitido, mas não se desfaz. */
export const ehContaSua = (vendedor, contas = []) => !!vendedor && contas.some((n) => String(n).toLowerCase() === String(vendedor).toLowerCase());

/** Quanto falta para o anúncio sair da retenção (ms); 0 = já dá para comprar. */
export const retencaoRestante = (anuncio, agora = Date.now()) => Math.max(0, inteiro(anuncio?.compravelEm) - agora);

/**
 * Pedido de compra de um anúncio (um pokémon, ou um item avulso). `saldo`: o da moeda do anúncio.
 * Devolve { ok, motivo } ou { ok: true, msg }.
 */
export function pedidoDoAnuncio(anuncio, { gemasLiberadas = false, saldo = 0, agora = Date.now(), qtd = 1 } = {}) {
  if (!anuncio || !Number.isSafeInteger(Number(anuncio.id)) || Number(anuncio.id) <= 0) return { ok: false, motivo: 'anúncio não encontrado (leia a vitrine de novo)' };
  const moeda = anuncio.moeda === 'orb' ? 'orb' : 'gold';
  const preco = inteiro(anuncio.preco);
  const n = Math.min(Math.max(1, inteiro(qtd)), Math.max(1, inteiro(anuncio.qtd) || 1));
  if (!(preco > 0)) return { ok: false, motivo: 'anúncio sem preço' };
  if (moeda === 'orb' && !gemasLiberadas) return { ok: false, motivo: 'compra em Gemas desligada (ligue em Preferências > Compras)' };
  const falta = retencaoRestante(anuncio, agora);
  if (falta > 0) return { ok: false, motivo: `anúncio em retenção: libera em ${Math.ceil(falta / 1000)} s`, retencaoMs: falta };
  if (preco * n > saldo) return { ok: false, motivo: `saldo insuficiente: custa ${(preco * n).toLocaleString('pt-BR')} ${nomeDaMoeda(moeda)} e a conta tem ${inteiro(saldo).toLocaleString('pt-BR')}` };
  return { ok: true, msg: { t: 'market.comprar', id: Number(anuncio.id), qtd: n, preco, moeda, sorteioUi: 1 }, total: preco * n };
}

/** Pedido da cotação do "Comprar em quantidade" (só leitura). */
export function pedidoDeCotacao({ itemId, moeda, qtd, seq }) {
  const n = inteiro(qtd);
  if (!(inteiro(itemId) > 0)) return { ok: false, motivo: 'item inválido' };
  if (!(n > 0)) return { ok: false, motivo: 'digite a quantidade' };
  return { ok: true, msg: { t: 'market.cotarLote', tipo: 'item', itemId: inteiro(itemId), moeda: moeda === 'orb' ? 'orb' : 'gold', qtd: Math.min(n, MAX_QTD_LOTE), seq: inteiro(seq) || 1 } };
}

/** A resposta da cotação do jogo, limpa para a tela (faixas de preço, vendedores e o total). */
export function normalizarCotacao(m = {}) {
  const lista = (v) => (Array.isArray(v) ? v : []);
  return {
    itemId: inteiro(m.itemId),
    moeda: m.moeda === 'orb' ? 'orb' : 'gold',
    seq: inteiro(m.seq),
    qtd: inteiro(m.qtd),
    pedido: inteiro(m.pedido),
    total: inteiro(m.total),
    precoMax: inteiro(m.precoMax),
    anuncios: inteiro(m.anuncios),
    disponivel: inteiro(m.disponivel),
    noTeto: !!m.noTeto,
    faixas: lista(m.faixas).slice(0, 40).map((f) => ({ qtd: inteiro(f.qtd), preco: inteiro(f.preco), anuncios: inteiro(f.anuncios) })),
    vendedores: lista(m.vendedores).slice(0, 60).map((v) => ({ vendedor: String(v.vendedor ?? '').slice(0, 40), qtd: inteiro(v.qtd), preco: inteiro(v.preco) })),
  };
}

/**
 * Pedido da compra em quantidade, a partir da cotação que o jogo mandou (nunca de números da tela).
 * O jogo compra dos mais baratos aos mais caros, cada um pelo preço dele, até precoMax por unidade e
 * nunca passando do total da cotação.
 */
export function pedidoDoLote(cot, { gemasLiberadas = false, saldo = 0, agora = Date.now() } = {}) {
  if (!cot) return { ok: false, motivo: 'peça o preço primeiro' };
  if (agora - inteiro(cot.recebidaEm) > VALIDADE_COTACAO_MS) return { ok: false, motivo: 'o preço tem mais de 1 min: peça de novo' };
  if (!(cot.qtd > 0) || !(cot.total > 0) || !(cot.precoMax > 0)) return { ok: false, motivo: 'ninguém está vendendo agora' };
  if (cot.moeda === 'orb' && !gemasLiberadas) return { ok: false, motivo: 'compra em Gemas desligada (ligue em Preferências > Compras)' };
  if (cot.total > saldo) return { ok: false, motivo: `saldo insuficiente: custa ${cot.total.toLocaleString('pt-BR')} ${nomeDaMoeda(cot.moeda)} e a conta tem ${inteiro(saldo).toLocaleString('pt-BR')}` };
  return { ok: true, msg: { t: 'market.comprarLote', tipo: 'item', itemId: cot.itemId, moeda: cot.moeda, qtd: cot.qtd, precoMax: cot.precoMax, totalMax: cot.total } };
}

// Recusas do jogo, em palavras do hub (as chaves são as do jogo).
const RECUSAS = {
  'market.retencao': 'o anúncio ainda estava em retenção',
  'market.sorteioPerdeu': 'outro jogador levou o anúncio no sorteio da liberação',
  'market.sorteioSemGemas': 'saldo de gemas insuficiente para entrar no sorteio',
  'market.sorteioSemCoins': 'saldo de ouro insuficiente para entrar no sorteio',
  'market.loteInvalido': 'o jogo recusou o pedido em quantidade',
  'market.diamanteFora': 'diamante não se vende no Mercado',
};
export const textoDaRecusa = (chave) => RECUSAS[chave] ?? (chave ? `o jogo recusou (${String(chave).slice(0, 60)})` : 'o jogo recusou');

const MOTIVOS_LOTE = {
  saldo: 'o saldo acabou',
  teto: 'o resto passaria do total aceito',
  faltou: 'os outros anúncios saíram ou subiram de preço',
  saiu: 'a conta saiu do jogo no meio da compra',
  tempo: 'a compra demorou demais e parou',
  erro: 'um anúncio falhou na entrega (fale com o suporte do jogo)',
};

/**
 * Registro das compras feitas pelo hub, com o resultado que o jogo devolveu.
 * estado: enviada → sorteio → comprada | parcial | nada | perdeu | recusada | codigo | sem-resposta
 */
export class RegistroDeCompras {
  constructor(lista = [], { agora = () => Date.now() } = {}) {
    this.agora = agora;
    this.lista = Array.isArray(lista) ? lista.filter((x) => x && typeof x === 'object').slice(0, MAX_REGISTROS) : [];
    this.seq = this.lista.reduce((m, x) => Math.max(m, inteiro(x.n)), 0);
  }

  anotar({ nick, tipo, descricao, moeda = 'gold', valor = 0, qtd = 1, anuncioId = null, itemId = null, vendedor = null, daCasa = false }) {
    const r = {
      n: ++this.seq, em: this.agora(), nick, tipo, descricao: String(descricao ?? '').slice(0, 80), moeda, valor: inteiro(valor), qtd: inteiro(qtd),
      anuncioId, itemId, vendedor, daCasa: !!daCasa, estado: 'enviada', detalhe: null,
    };
    this.lista.unshift(r);
    if (this.lista.length > MAX_REGISTROS) this.lista.length = MAX_REGISTROS;
    return r;
  }

  pendentes(nick) {
    return this.lista.filter((r) => r.nick === nick && (r.estado === 'enviada' || r.estado === 'sorteio'));
  }

  // A mais antiga ainda sem resposta que combina (as respostas chegam na ordem dos pedidos).
  achar(nick, teste) {
    const p = this.pendentes(nick).filter(teste);
    return p[p.length - 1] ?? null;
  }

  fechar(r, estado, detalhe = null, extra = {}) {
    if (!r) return null;
    Object.assign(r, extra, { estado, detalhe, fimEm: this.agora() });
    return r;
  }

  /** Evento da batalha (marketComprado, marketCompradoLote, mktSorteio, tfaPedir). Devolve o registro mexido ou null. */
  aoEvento(nick, e = {}) {
    if (e.k === 'marketComprado') {
      const r = this.achar(nick, (x) => x.tipo === 'anuncio' && (e.id == null || Number(x.anuncioId) === Number(e.id)))
        ?? this.achar(nick, (x) => x.tipo === 'anuncio');
      return this.fechar(r, 'comprada', e.trancado ? 'chegou na Coleção' : null, e.descricao ? { descricao: String(e.descricao).slice(0, 80) } : {});
    }
    if (e.k === 'marketCompradoLote') {
      const r = this.achar(nick, (x) => x.tipo === 'lote' && (e.itemId == null || Number(x.itemId) === Number(e.itemId)));
      if (!r) return null;
      const qtd = inteiro(e.qtd);
      const estado = qtd <= 0 ? 'nada' : qtd < inteiro(e.pedido ?? r.qtd) ? 'parcial' : 'comprada';
      return this.fechar(r, estado, e.motivo ? MOTIVOS_LOTE[e.motivo] ?? null : null, { qtdComprada: qtd, valor: qtd > 0 ? inteiro(e.total) : 0, anuncios: inteiro(e.anuncios), vendedores: inteiro(e.vendedores) });
    }
    if (e.k === 'mktSorteio') {
      const r = this.achar(nick, (x) => x.tipo === 'anuncio' && Number(x.anuncioId) === Number(e.id));
      if (!r) return null;
      if (e.fase === 'entrou') { r.estado = 'sorteio'; return r; }
      if (e.fase === 'fim' && !e.ok) return this.fechar(r, e.perdeu ? 'perdeu' : 'recusada', e.perdeu ? 'outro jogador levou no sorteio' : textoDaRecusa(e.msg));
      return null;
    }
    if (e.k === 'tfaPedir' && e.acao === 'compra') {
      const r = this.achar(nick, () => true);
      return this.fechar(r, 'codigo', 'a conta pede o código de duas etapas: termine a compra na janela do jogo');
    }
    return null;
  }

  /** Recusa do jogo (mensagem de erro com chave do Mercado) para a compra mais antiga sem resposta da conta. */
  aoAviso(nick, chave) {
    if (!/^(market|teto)\./.test(String(chave ?? ''))) return null;
    const r = this.achar(nick, (x) => this.agora() - x.em < ESPERA_RESULTADO_MS);
    return this.fechar(r, 'recusada', textoDaRecusa(chave));
  }

  /** Compras sem resposta há mais de 1 min viram "sem resposta" (confira no jogo). */
  vencer() {
    const mexidos = [];
    for (const r of this.lista) {
      if ((r.estado === 'enviada' || r.estado === 'sorteio') && this.agora() - r.em > ESPERA_RESULTADO_MS) mexidos.push(this.fechar(r, 'sem-resposta', 'o jogo não respondeu: confira no Mercado do jogo'));
    }
    return mexidos;
  }

  daConta(nick, n = 15) {
    return this.lista.filter((r) => !nick || r.nick === nick).slice(0, n);
  }

  paraSalvar() {
    return this.lista.slice(0, MAX_REGISTROS);
  }
}

export const TEXTO_ESTADO = {
  enviada: 'enviada, esperando o jogo',
  sorteio: 'no sorteio da liberação',
  comprada: 'comprada',
  parcial: 'comprada em parte',
  nada: 'nada comprado',
  perdeu: 'perdeu no sorteio',
  recusada: 'recusada pelo jogo',
  codigo: 'precisa do código (termine no jogo)',
  'sem-resposta': 'sem resposta',
};

/**
 * Aviso do Windows com o resultado de uma compra feita pelo hub (ela leva até 2 min por causa do sorteio, e a
 * janela de compra pode já estar fechada). null = estado que não avisa (ainda esperando o jogo).
 */
export function avisoDaCompra(r) {
  if (!r || ['enviada', 'sorteio'].includes(r.estado)) return null;
  const moeda = r.moeda === 'orb' ? 'gemas' : 'de ouro';
  const valor = (v) => `${inteiro(v).toLocaleString('pt-BR')} ${moeda}`;
  const desc = String(r.descricao || 'item').slice(0, 80);
  const textos = {
    comprada: r.tipo === 'lote' ? `${inteiro(r.qtdComprada ?? r.qtd).toLocaleString('pt-BR')} × ${desc} por ${valor(r.valor)}.` : `${desc} por ${valor(r.valor)}.${r.detalhe ? ` ${r.detalhe.charAt(0).toUpperCase()}${r.detalhe.slice(1)}.` : ''}`,
    parcial: `${inteiro(r.qtdComprada).toLocaleString('pt-BR')} de ${inteiro(r.qtd).toLocaleString('pt-BR')} × ${desc} por ${valor(r.valor)}${r.detalhe ? `: ${r.detalhe}` : ''}.`,
    nada: `${desc}: nada comprado${r.detalhe ? ` (${r.detalhe})` : ''}.`,
    perdeu: `${desc}: outro jogador levou no sorteio. Nada foi cobrado.`,
    recusada: `${desc}: ${r.detalhe ?? 'o jogo recusou'}.`,
    codigo: `${desc}: a conta pede o código de duas etapas. Termine a compra na janela do jogo.`,
    'sem-resposta': `${desc}: o jogo não respondeu. Confira no Mercado do jogo.`,
  };
  const titulos = { comprada: 'compra feita', parcial: 'compra feita em parte', nada: 'compra não saiu', perdeu: 'compra perdida no sorteio', recusada: 'compra recusada', codigo: 'compra precisa do código', 'sem-resposta': 'compra sem resposta' };
  if (!textos[r.estado]) return null;
  return { tipo: 'compra', titulo: `${r.nick}: ${titulos[r.estado]}`, texto: textos[r.estado], alvo: 'hub' };
}

