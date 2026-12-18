// Avisos que nascem de um evento na hora (não de uma situação que dura): shiny, drop raro, desmaio, e a
// hunt melhor que libera quando o treinador sobe de nível. Sem Electron, para dar para testar.

import { DROPS_RAROS, DROPS_RAROS_PADRAO, dropsRarosDoEvento, idsQueAvisam } from './drops-raros.js';

// Os drops que valem aviso vêm de drops-raros.js (a lista do jogo; o boss token é comum demais para avisar).
export { DROPS_RAROS };
const MIN = 60_000;
const DESMAIO_JANELA_MS = 10 * MIN;

export class AvisosDeEventos {
  constructor() {
    this.desmaios = new Map(); // nick -> [em]
    this.ultimoDesmaioAvisado = new Map(); // nick -> em
    this.selvagem = new Map(); // nick -> nome do selvagem da luta de agora
    this.catalogoDrops = DROPS_RAROS_PADRAO;
    this.dropsQueAvisam = idsQueAvisam(DROPS_RAROS_PADRAO);
  }

  /** Quais drops avisam: o catálogo (com os ids do welcome) e os que você desligou. */
  mudarDrops(catalogo, desligados = {}) {
    this.catalogoDrops = catalogo?.length ? catalogo : DROPS_RAROS_PADRAO;
    this.dropsQueAvisam = idsQueAvisam(this.catalogoDrops, desligados);
  }

  /**
   * Um evento de batalha ({ k, ... }) vira aviso ou nada.
   *  nomeDoItem(id): nome do item no catálogo do jogo (opcional)
   */
  aoEvento(nick, e, agora = Date.now(), nomeDoItem = () => null) {
    if (!e) return null;
    if (e.k === 'spawn' && e.nome) this.selvagem.set(nick, e.nome);
    if (e.k === 'bola' && e.shiny) {
      const nome = this.selvagem.get(nick);
      return { tipo: 'shiny', titulo: `${nick}: shiny à vista!`, texto: `${nome ? `${nome} shiny apareceu` : 'Apareceu um shiny'}; a bola já foi arremessada.`, alvo: 'conta:capturas', ...(nome ? { imagem: { pokemon: [], nome } } : {}) };
    }
    if (e.k === 'capturado' && e.pokemon?.shiny) {
      const p = e.pokemon;
      return { tipo: 'shiny', titulo: `${nick}: shiny capturado!`, texto: `${p.nome ?? 'Pokémon'} shiny${p.level ? `, nível ${p.level}` : ''}${p.quality != null ? `, qualidade ${Number(p.quality).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}` : ''}.`, alvo: 'conta:capturas', imagem: { pokemon: [p.lookShiny, p.looktype].map(Number).filter((x) => x > 1), nome: p.nome ?? null } };
    }
    if ((e.k === 'morte' && e.quem === 'selvagem') || e.k === 'bossMorto') {
      const raros = dropsRarosDoEvento(e, this.dropsQueAvisam);
      if (!raros.length) return null;
      const nomeDoCatalogo = (id) => this.catalogoDrops.find((d) => d.id === id)?.nome ?? DROPS_RAROS[id] ?? `Item ${id}`;
      const nomes = raros.map((d) => `${nomeDoItem(Number(d.itemId)) ?? nomeDoCatalogo(Number(d.itemId))}${Number(d.qtd) > 1 ? ` ×${d.qtd}` : ''}`);
      return { tipo: 'drop', titulo: `${nick}: drop raro${e.k === 'bossMorto' ? ' do boss' : ''}!`, texto: `${nomes.join(', ')}${e.nome ? `, de ${e.nome}` : ''}.`, alvo: 'hub', imagem: { item: Number(raros[0].itemId) } };
    }
    if (e.k === 'marketVendido') {
      // Venda de um anúncio seu no mercado da comunidade (moeda 'orb' = gemas; o resto é ouro).
      const gemas = e.moeda === 'orb';
      const valor = Number(e.valor);
      return {
        tipo: 'venda', moeda: gemas ? 'gemas' : 'ouro', titulo: `${nick}: venda no mercado`,
        texto: `${String(e.descricao ?? 'Item').slice(0, 120)} vendido${Number.isFinite(valor) && valor > 0 ? ` por ${valor.toLocaleString('pt-BR')} ${gemas ? 'gemas' : 'de ouro'}` : ''}.`, alvo: 'hub',
      };
    }
    if (e.k === 'morte' && e.quem !== 'selvagem') {
      // Desmaio: avisa o primeiro e depois no máximo um aviso a cada 10 min, com a contagem.
      const lista = [...(this.desmaios.get(nick) ?? []).filter((t) => agora - t <= DESMAIO_JANELA_MS), agora];
      this.desmaios.set(nick, lista);
      if (agora - (this.ultimoDesmaioAvisado.get(nick) ?? -Infinity) < DESMAIO_JANELA_MS) return null;
      this.ultimoDesmaioAvisado.set(nick, agora);
      return {
        tipo: 'desmaio', titulo: `${nick}: seu pokémon desmaiou`,
        texto: lista.length > 1 ? `${lista.length} desmaios nos últimos 10 min. A hunt pode estar pesada demais, ou as poções acabando.` : 'A hunt pode estar pesada demais, ou as poções acabando. Se repetir, o hub avisa de novo.',
        alvo: 'caca',
      };
    }
    return null;
  }
}

/**
 * Mensagem privada recebida (de um amigo ou de uma conversa de comércio). O aviso diz só quem mandou: o
 * conteúdo fica no jogo (e não vai para o Discord).
 *  m: { de, tipo: 'amigo' | 'comercio', desafio }
 */
export function avisoDeMensagem(nick, m) {
  if (!m?.de) return null;
  const de = String(m.de).slice(0, 40);
  return {
    tipo: 'mensagem', titulo: `${nick}: mensagem de ${de}`,
    texto: m.desafio ? `${de} te desafiou para uma batalha. Responda no jogo.` : m.tipo === 'comercio' ? `${de} mandou mensagem numa conversa de comércio. Leia no jogo.` : `${de} mandou mensagem privada. Leia no jogo.`,
    alvo: 'hub',
  };
}

/** Hunts que ficam liberadas ao subir de `antes` para `agora` (nível da hunt <= nível do treinador). */
export function huntsLiberadas(hunts = [], antes, agora) {
  if (!(agora > antes)) return [];
  return hunts.filter((h) => Number(h.nivel ?? 1) > antes && Number(h.nivel ?? 1) <= agora);
}

/**
 * Se a melhor hunt da consulta é uma das que acabaram de liberar e rende bem mais que a de agora.
 *  consulta: resultado de ConsultaDeHunt.consultar (linhas em ordem de XP/h, atual)
 */
export function avisoDeHuntMelhor({ nick, consulta, novas, ganhoMinimo = 0.05 }) {
  const melhor = consulta?.linhas?.[0];
  const atual = consulta?.atual;
  if (!melhor || !novas?.some((h) => h.slug === melhor.slug)) return null;
  if (atual && melhor.slug === atual.slug) return null;
  const ganho = atual?.xpH > 0 ? melhor.xpH / atual.xpH - 1 : null;
  if (ganho != null && ganho < ganhoMinimo) return null;
  const pct = ganho != null ? `+${Math.round(ganho * 100)}% de XP/h que ${atual.nome}` : `${Math.round(melhor.xpH).toLocaleString('pt-BR')} XP/h`;
  return {
    tipo: 'melhorHunt', chave: `melhor:${nick}:${melhor.slug}`,
    titulo: `${nick}: hunt melhor liberada`, texto: `${melhor.nome} (nível ${melhor.nivel}): ${pct}. A troca é você quem faz, em Onde caçar.`, alvo: 'caca',
  };
}

/**
 * Verificação de humano (o jogo mandou captcha.pedir): enquanto você não confirmar no jogo, as ações da conta ficam
 * suspensas. O hub nunca responde o desafio por você.
 */
export function avisoDeVerificacao(nick, { celular = false } = {}) {
  return {
    tipo: 'captcha', chave: `captcha:${nick}`,
    titulo: `${nick}: o jogo pediu verificação de humano`,
    texto: `Enquanto você não confirmar, as ações da conta ficam suspensas. ${celular ? 'Toque em Ver o jogo' : 'Abra Ver o jogo'} e confirme que é você; o ${celular ? 'app' : 'hub'} não responde o desafio por você.`,
    alvo: nick,
  };
}
