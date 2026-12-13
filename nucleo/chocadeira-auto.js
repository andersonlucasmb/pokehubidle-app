// Chocadeira automática: quando há ovo na bolsa e chocadeira livre, o hub coloca o ovo para chocar.
// Usa o mesmo pedido do botão "Chocar aqui" da tela oficial ({ t: 'chocadeira.colocar', slot, ovo }).
// O jogo choca sozinho quando o tempo acaba (evento "ovoChocou"). Nunca compra chocadeira nem acende
// a lâmpada (as duas custam diamantes).

// Ovos do jogo (shared/chocadeira.mjs e shared/ovo-shiny.mjs).
export const OVOS = [
  { id: 'shiny', itemId: 70094, nome: 'Shiny Egg', horas: 48 },
  { id: 'p4', itemId: 70093, nome: 'Mystery Egg P4', horas: 24 },
  { id: 'p3', itemId: 70092, nome: 'Mystery Egg P3', horas: 12 },
  { id: 'p2', itemId: 70091, nome: 'Mystery Egg P2', horas: 6 },
];
export const OVO_POR_ID = new Map(OVOS.map((o) => [o.id, o]));
export const CHOCADEIRAS_MAX = 6;

/** Chocadeiras da conta: quantas tem (1 grátis, até 6) e quais estão ocupadas. */
export function estadoDaChocadeira(conta) {
  const b = conta?.chocadeira && typeof conta.chocadeira === 'object' ? conta.chocadeira : {};
  const total = Math.max(1, Math.min(CHOCADEIRAS_MAX, Math.floor(Number(b.total)) || 1));
  const ocupados = new Set((Array.isArray(b.ovos) ? b.ovos : []).map((o) => Math.floor(Number(o?.slot))).filter((s) => Number.isInteger(s) && s >= 0 && s < total));
  return { total, ocupados, livres: [...Array(total).keys()].filter((s) => !ocupados.has(s)) };
}

/** Ovos na bolsa, na ordem de prioridade (Shiny, P4, P3, P2). */
export function ovosNaBolsa(conta) {
  const itens = conta?.items ?? {};
  return OVOS.map((o) => ({ ...o, qtd: Math.max(0, Math.floor(Number(itens[o.itemId] ?? itens[String(o.itemId)]) || 0)) })).filter((o) => o.qtd > 0);
}

/**
 * Por conta: no máximo um pedido por vez, espera o jogo confirmar (o ovo aparece na chocadeira ou some da
 * bolsa) antes do próximo, e para sozinho se o jogo recusar 3 vezes seguidas (tenta de novo depois de 30 min).
 */
export class ChocadeiraAuto {
  constructor({ esperaMs = 15_000, intervaloMs = 5_000, maxPorHora = 12, pausaMs = 30 * 60_000 } = {}) {
    Object.assign(this, { esperaMs, intervaloMs, maxPorHora, pausaMs });
    this.contas = new Map();
  }

  estado(nick) {
    if (!this.contas.has(nick)) this.contas.set(nick, { pendente: null, ultimoEm: 0, enviados: [], falhas: 0, pausaAte: 0 });
    return this.contas.get(nick);
  }

  /** O que fazer agora para esta conta: { enviar, log } ou null. */
  passo(nick, conta, { ligado = true, podeAgir = true, agora = Date.now() } = {}) {
    if (!ligado || !podeAgir || !conta) return null;
    const st = this.estado(nick);
    const ch = estadoDaChocadeira(conta);
    const bolsa = ovosNaBolsa(conta);
    if (st.pendente) {
      const p = st.pendente;
      const qtd = bolsa.find((o) => o.id === p.ovo)?.qtd ?? 0;
      if (ch.ocupados.has(p.slot) || qtd < p.qtdAntes) { st.pendente = null; st.falhas = 0; } // o jogo aceitou
      else if (agora - p.em < this.esperaMs) return null;
      else {
        st.pendente = null;
        if (++st.falhas >= 3) { st.pausaAte = agora + this.pausaMs; st.falhas = 0; return { parou: 'o jogo não aceitou o ovo 3 vezes seguidas; tento de novo em 30 min' }; }
      }
    }
    if (agora < st.pausaAte || agora - st.ultimoEm < this.intervaloMs) return null;
    st.enviados = st.enviados.filter((t) => agora - t < 3_600_000);
    if (st.enviados.length >= this.maxPorHora) return null;
    const slot = ch.livres[0];
    const ovo = bolsa[0];
    if (slot == null || !ovo) return null;
    st.pendente = { slot, ovo: ovo.id, qtdAntes: ovo.qtd, em: agora };
    st.ultimoEm = agora;
    st.enviados.push(agora);
    return { enviar: { t: 'chocadeira.colocar', slot, ovo: ovo.id }, log: `colocar ${ovo.nome} na chocadeira ${slot + 1} (${ovo.horas} h; ${ovo.qtd - 1} ${ovo.qtd - 1 === 1 ? 'fica' : 'ficam'} na bolsa)` };
  }

  /** Resumo para a tela/diagnóstico. */
  resumo(nick, conta) {
    const ch = estadoDaChocadeira(conta);
    const b = conta?.chocadeira?.ovos ?? [];
    return {
      total: ch.total, livres: ch.livres.length,
      chocando: b.map((o) => ({ slot: Number(o.slot), ovo: o.ovo, nome: OVO_POR_ID.get(o.ovo)?.nome ?? o.ovo, fim: Number(o.fim) || null, luz: o.luz === true })),
      naBolsa: ovosNaBolsa(conta).map(({ id, nome, qtd }) => ({ id, nome, qtd })),
      pausado: this.estado(nick).pausaAte > Date.now(),
    };
  }
}
