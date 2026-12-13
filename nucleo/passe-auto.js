// Passe de Batalha: acompanhar a trilha de cada conta e, se você ligar, resgatar o prêmio do dia sozinho.
// O resgate é grátis e usa o mesmo pedido do botão "Resgatar" da janela do Passe ({ t: 'passe.resgatar' }).
// Comprar o Passe Premium custa diamantes e nunca passa (o Guardião só deixa o resgate).
// A trilha, os prêmios e as contas do dia vêm do próprio jogo (shared/passe-batalha.mjs), baixados enquanto o
// hub roda; sem esse módulo, o hub ainda sabe se o dia já foi resgatado pelo estado da conta (passe.ultimo).
// Regras do jogo (Termos, seção 5): automação é permitida, com as mesmas regras de quem joga na mão.

import { FUSO_BRASILIA_MS } from './lembretes.js';

const DIA = 86_400_000;
const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : null);
const hojeDoPasse = (agora) => Math.floor((agora + FUSO_BRASILIA_MS) / DIA); // o dia do Passe vira à meia-noite de Brasília

/**
 * Situação do Passe numa conta.
 *  mod: o módulo do jogo (opcional). → { nivelOk, nivelMin, degrau, jaPegouHoje, quebrou, vipAtivo, vipPendenteHoje,
 *        pendente, viradaEm, total, ciclos, hoje: { free, vip, bau, tier } | null, baus: [{ dia, emDias, tier }] }
 */
export function situacaoDoPasse(conta, mod = null, agora = Date.now()) {
  const passe = conta?.passe && typeof conta.passe === 'object' ? conta.passe : {};
  const nivelMin = n(mod?.PASSE_NIVEL_MIN) ?? 10;
  const nivelOk = (n(conta?.level) ?? 0) >= nivelMin;
  let st = null;
  if (typeof mod?.estadoDoPasse === 'function') {
    try { st = mod.estadoDoPasse({ passe }, agora); } catch { st = null; }
  }
  if (!st) {
    // Sem o módulo: só o que o estado da conta diz com certeza.
    const hoje = hojeDoPasse(agora);
    const ultimo = n(passe.ultimo);
    const jaPegouHoje = ultimo === hoje;
    const vipAtivo = (n(passe.vipAte) ?? 0) > agora;
    const degrauGravado = n(passe.degrau) ?? 0;
    st = {
      degrau: jaPegouHoje ? degrauGravado : ultimo === hoje - 1 ? degrauGravado + 1 : 1,
      jaPegouHoje, quebrou: ultimo != null && ultimo < hoje - 1, vipAtivo,
      vipPendenteHoje: vipAtivo && jaPegouHoje && n(passe.ultimoVip) !== hoje,
      viradaEm: (hoje + 1) * DIA - FUSO_BRASILIA_MS, total: n(passe.total) ?? 0, ciclos: n(passe.ciclos) ?? 0,
    };
  }
  const degrau = Math.max(1, n(st.degrau) ?? 1);
  let hoje = null;
  let baus = [];
  try {
    const d = mod?.degrauDaTrilha?.(degrau);
    if (d) hoje = { free: d.free ?? [], vip: d.vip ?? [], bau: !!d.bau, tier: d.tier ?? null };
    baus = (Array.isArray(mod?.TRILHA) ? mod.TRILHA : []).filter((x) => x.bau && x.dia > degrau - (st.jaPegouHoje ? 0 : 1)).map((x) => ({ dia: x.dia, emDias: x.dia - degrau, tier: x.tier ?? null }));
  } catch { hoje = null; baus = []; }
  // Passe Premium (produto à parte do VIP): até quando vale e até que dia da trilha ele cobre os resgates.
  const premiumAte = (n(passe.vipAte) ?? 0) > 0 ? n(passe.vipAte) : null;
  const premium = premiumAte != null && premiumAte > agora;
  return {
    premium, premiumAte: premium ? premiumAte : null, premiumVenceuEm: !premium && premiumAte ? premiumAte : null,
    premiumAteDia: premium && n(st.alcanceVip) > 0 ? n(st.alcanceVip) : null,
    nivelOk, nivelMin, degrau, jaPegouHoje: !!st.jaPegouHoje, quebrou: !!st.quebrou, vipAtivo: !!st.vipAtivo, vipPendenteHoje: !!st.vipPendenteHoje,
    pendente: nivelOk && (!st.jaPegouHoje || !!st.vipPendenteHoje), viradaEm: n(st.viradaEm), total: n(st.total) ?? 0, ciclos: n(st.ciclos) ?? 0,
    dias: n(mod?.PASSE_DIAS) ?? 30, hoje, baus,
  };
}

/**
 * Por conta: espera um tempo sorteado (1 a 10 min) depois que o resgate fica disponível, manda um pedido, espera o
 * jogo confirmar (a mensagem do resgate, ou o estado mostrar o dia pego) e para sozinho se o jogo recusar 3 vezes
 * seguidas (tenta de novo em 1 h). No máximo 4 pedidos por hora por conta.
 */
export class PasseAuto {
  constructor({ esperaMin = 60_000, esperaMax = 600_000, confirmaMs = 20_000, maxPorHora = 4, pausaMs = 3_600_000, sortear = Math.random } = {}) {
    Object.assign(this, { esperaMin, esperaMax, confirmaMs, maxPorHora, pausaMs, sortear });
    this.contas = new Map();
  }

  estado(nick) {
    if (!this.contas.has(nick)) this.contas.set(nick, { esperaAte: null, enviadoEm: 0, enviados: [], falhas: 0, pausaAte: 0 });
    return this.contas.get(nick);
  }

  /** O jogo confirmou o resgate. */
  confirmar(nick) {
    const st = this.estado(nick);
    st.enviadoEm = 0;
    st.falhas = 0;
    st.esperaAte = null;
  }

  /** O que fazer agora: { enviar, log } | { parou } | null. */
  passo(nick, conta, { ligado = false, podeAgir = true, agora = Date.now(), mod = null } = {}) {
    const st = this.estado(nick);
    if (!ligado || !podeAgir || !conta) { st.esperaAte = null; return null; }
    const sit = situacaoDoPasse(conta, mod, agora);
    if (!sit.pendente) { st.esperaAte = null; st.enviadoEm = 0; st.falhas = 0; return null; }
    if (st.enviadoEm) {
      if (agora - st.enviadoEm < this.confirmaMs) return null;
      st.enviadoEm = 0;
      if (++st.falhas >= 3) { st.falhas = 0; st.pausaAte = agora + this.pausaMs; st.esperaAte = null; return { parou: 'o jogo não confirmou o resgate do Passe 3 vezes seguidas; tento de novo em 1 h' }; }
    }
    if (agora < st.pausaAte) return null;
    if (st.esperaAte == null) {
      st.esperaAte = agora + this.esperaMin + Math.floor(this.sortear() * (this.esperaMax - this.esperaMin));
      return null;
    }
    if (agora < st.esperaAte) return null;
    st.enviados = st.enviados.filter((t) => agora - t < 3_600_000);
    if (st.enviados.length >= this.maxPorHora) return null;
    st.enviadoEm = agora;
    st.enviados.push(agora);
    const qual = sit.jaPegouHoje ? 'o prêmio Premium do dia' : `o Dia ${sit.degrau} da trilha`;
    return { enviar: { t: 'passe.resgatar' }, log: `resgatar ${qual} do Passe de Batalha (grátis)` };
  }
}

/**
 * Condições para o Vigia: o Passe Premium de uma conta acaba nas próximas 24 h (um aviso por compra; se você
 * renovar, a data muda e o aviso arma de novo).
 */
export function condicoesDoPremium(contas, agora = Date.now()) {
  return (contas ?? []).filter((c) => c?.premiumAte).map((c) => {
    const falta = c.premiumAte - agora;
    return {
      chave: `premium:${c.nick}:${c.premiumAte}`, tipo: 'passe', ativo: falta > 0 && falta <= DIA, esperarMs: 0, rearmar: false,
      titulo: `${c.nick}: o Passe Premium acaba em ${Math.max(1, Math.round(falta / 3_600_000))} h`,
      texto: 'Depois disso, os resgates do Passe ficam só com o prêmio grátis. Renovar é na janela do Passe, no jogo (custa diamantes; o hub nunca compra).',
      alvo: 'passe',
    };
  });
}

/** Texto curto de um prêmio da trilha. `nomeDoItem(id)` e `nomeDaBola(id)` vêm do catálogo do jogo. */
export function textoDoPremio(p, { nomeDoItem = () => null, nomeDaBola = () => null } = {}) {
  const q = Number(p?.qtd);
  const qtd = Number.isFinite(q) ? q.toLocaleString('pt-BR') : '';
  switch (p?.tipo) {
    case 'coins': return `${qtd} de ouro`;
    case 'bola': return `${nomeDaBola(p.id) ?? `Bola #${p.id}`} ×${qtd}`;
    case 'item': return `${nomeDoItem(p.id) ?? `Item #${p.id}`} ×${qtd}`;
    case 'boost': return `${NOME_BOOST[p.boost] ?? `Boost ${p.boost}`} ${Number(p.horas) || 0} h`;
    case 'vip': return `${Number(p.dias) || 0} dias de VIP`;
    default: return '';
  }
}
const NOME_BOOST = { xp: 'XP Boost', pokexp: 'Boost de XP do pokémon', loot: 'Loot Boost', captura: 'Capture Boost', shiny: 'Shiny Boost' };

/** Aviso do resgate confirmado pelo jogo ({ degrau, premios: [{ trilha, ... }], fechouCiclo }). */
export function avisoDoResgate(nick, r, nomes = {}) {
  if (!r || !Number.isFinite(Number(r.degrau))) return null;
  const premios = (Array.isArray(r.premios) ? r.premios : []).map((p) => `${textoDoPremio(p, nomes)}${p.trilha === 'vip' ? ' (Premium)' : ''}`).filter(Boolean);
  return {
    tipo: 'passe', titulo: `${nick}: Passe de Batalha, Dia ${r.degrau} resgatado`,
    texto: `${premios.length ? premios.join(', ') : 'Prêmio do dia na conta'}.${r.fechouCiclo ? ' Trilha completa: amanhã recomeça no Dia 1.' : ''}`, alvo: 'passe',
  };
}
