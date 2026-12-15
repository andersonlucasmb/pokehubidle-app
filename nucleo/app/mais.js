// O que veio do hub na 1.2: Objetivos do dia e da semana, Histórico (7, 30 e 90 dias, com as quedas),
// Comparar contas, Meta de ouro e os diamantes do Discord (resgate de código). As regras são as do hub:
// marcar objetivo e resgatar código são sempre do seu toque; o código passa pelo Guardião, que só deixa sair
// com a autorização daquele toque; do código só fica guardado o começo.

import { condicoesDeObjetivos, marcar, normalizarObjetivos, quadroDeObjetivos, SUGESTOES, VIRADAS } from '../objetivos.js';
import { anotarDeltas, anotarStatus, comparativoDasContas, deltaDasMetricas, normalizarHistorico, podarHistorico, quedasDaConta, resumoDoHistorico } from '../historico.js';
import { RegistroDiscord, TEXTO_SITUACAO, codigoValido, ehAvisoDoDiscord, normalizarCodigo } from '../resgate-discord.js';
import { diaLocal } from '../pontos-dia.js';

export const CHAVES_MAIS = Object.freeze({
  objetivos: 'dados/objetivos.json',
  historico: 'dados/historico.json',
  resgates: 'dados/discord-resgates.json',
});
export const DIAS_VALIDOS = [7, 30, 90];
const diasValidos = (d) => (DIAS_VALIDOS.includes(Number(d)) ? Number(d) : 30);

/** Meta de ouro: quanto falta e em quanto tempo chega, pelo lucro por hora de agora (ouro da caça menos o gasto). */
export function metaDeOuro({ ouro, alvo, lucroH }) {
  const a = Math.floor(Number(alvo) || 0);
  const tem = Math.floor(Number(ouro) || 0);
  if (a <= 0) return { ok: false, motivo: 'diga quanto ouro quer ter' };
  const falta = Math.max(0, a - tem);
  if (!falta) return { ok: true, falta: 0, horas: 0, chegou: true };
  if (!(Number(lucroH) > 0)) return { ok: true, falta, horas: null, semLucro: true };
  return { ok: true, falta, horas: falta / lucroH };
}

const lerJson = async (armazem, chave, padrao) => {
  try {
    const c = await armazem.ler(chave);
    return c?.texto ? JSON.parse(c.texto) : padrao;
  } catch { return padrao; }
};

export class MaisDoApp {
  constructor(ctl) {
    this.ctl = ctl;
    this.objetivos = normalizarObjetivos({});
    this.historico = normalizarHistorico(null);
    this.resgates = new RegistroDiscord({}, { agora: () => ctl.agora() });
    this.mudou = { objetivos: false, historico: false, resgates: false };
    this.ultimas = new Map(); // nick -> { metricas, em }
    this.statusAntes = new Map();
  }

  async carregar() {
    const a = this.ctl.armazem;
    this.objetivos = normalizarObjetivos(await lerJson(a, CHAVES_MAIS.objetivos, {}));
    this.historico = normalizarHistorico(await lerJson(a, CHAVES_MAIS.historico, null));
    this.resgates = new RegistroDiscord(await lerJson(a, CHAVES_MAIS.resgates, {}), { agora: () => this.ctl.agora() });
  }

  ligarEventos() {
    const h = this.ctl.hub;
    h.on('status', ({ nick, status, motivo }) => {
      const de = this.statusAntes.get(nick);
      this.statusAntes.set(nick, status);
      if (de === status) return;
      anotarStatus(this.historico, { nick, de, para: status, motivo, em: this.ctl.agora() });
      this.mudou.historico = true;
    });
    h.on('convite', ({ nick, ...m }) => { this.resgates.aoConvite(nick, m); this.mudou.resgates = true; this.ctl.emit('resgate', { nick }); });
    h.on('avisoJogo', ({ nick, chave, params }) => {
      if (!ehAvisoDoDiscord(chave)) return;
      this.resgates.anotarAviso(nick, chave, params);
      this.mudou.resgates = true;
      this.ctl.emit('resgate', { nick });
    });
  }

  async salvar() {
    const a = this.ctl.armazem;
    for (const q of Object.keys(this.mudou)) {
      if (!this.mudou[q]) continue;
      this.mudou[q] = false;
      const dados = q === 'resgates' ? this.resgates.paraSalvar() : this[q];
      try { await a.gravar(CHAVES_MAIS[q], JSON.stringify(dados)); } catch (e) { this.mudou[q] = true; this.ctl.log(`${q}: não gravou (${e.message})`); }
    }
  }

  // ---------- Histórico: a cada minuto soma o que cada conta ganhou desde a leitura anterior ----------

  rodadaHistorico() {
    const agora = this.ctl.agora();
    const dia = diaLocal(agora);
    for (const s of this.ctl.hub.sessoes.values()) {
      const m = s.metricas;
      if (!m) continue;
      const antes = this.ultimas.get(s.nick);
      const delta = deltaDasMetricas(antes?.metricas, m);
      const online = s.status === 'online';
      const passou = antes && online ? Math.min(5 * 60_000, Math.max(0, agora - antes.em)) : 0;
      this.ultimas.set(s.nick, { metricas: { xpTreinador: m.xpTreinador, xpPokemon: m.xpPokemon, ouro: m.ouro, abates: m.abates, capturas: m.capturas, shinies: m.shinies }, em: agora });
      if (!antes && !online) continue;
      anotarDeltas(this.historico, { nick: s.nick, dia, delta: { ...delta, ms: passou }, hunt: s.conta?.huntSlug ?? null });
      this.mudou.historico = true;
    }
    podarHistorico(this.historico, dia);
    this.resgates.vencer();
  }

  historicoDaConta(nick, dias = 30) {
    if (!this.ctl.hub.sessoes.has(nick)) return { ok: false, erro: 'conta desconhecida' };
    const d = diasValidos(dias);
    const r = resumoDoHistorico(this.historico, nick, { dias: d, hoje: diaLocal(this.ctl.agora()) });
    const nomeDaHunt = (slug) => { try { return this.ctl.caca.xpBaseDaHunt(nick, slug)?.nome ?? null; } catch { return null; } };
    return { ok: true, periodo: d, ...r, hunts: r.hunts.slice(0, 15).map((h) => ({ ...h, nome: nomeDaHunt(h.slug) })), quedas: quedasDaConta(this.historico, nick) };
  }

  /** Ouro da caça por dia (para o extrato das Finanças). */
  ouroDaCaca() {
    return Object.fromEntries(Object.entries(this.historico.dias).map(([dia, contas]) => [dia, Object.fromEntries(Object.entries(contas).map(([n, v]) => [n, v.ouro]))]));
  }

  comparar(dias = 30) {
    const d = diasValidos(dias);
    const nicks = [...this.ctl.hub.sessoes.keys()];
    const hoje = diaLocal(this.ctl.agora());
    const livro = this.ctl.mercado.livro;
    const ouroCaca = this.ouroDaCaca();
    return {
      ok: true, dias: d,
      contas: comparativoDasContas(this.historico, nicks, { dias: d, hoje }).map((c) => {
        const e = livro.extrato({ nick: c.nick, dias: d, ouroDaCaca: ouroCaca, hoje });
        const gasto = e.porCategoria.filter((x) => x.moeda === 'ouro' && x.total < 0).reduce((t, x) => t - x.total, 0);
        return { ...c, gastoOuro: gasto, resultadoOuro: e.porMoeda.ouro.saldo, principal: c.nick === this.ctl.principal?.() };
      }),
    };
  }

  // ---------- Objetivos ----------

  nicks() { return [...this.ctl.hub.sessoes.keys()]; }

  quadro() {
    return { quadro: quadroDeObjetivos(this.objetivos, this.nicks(), this.ctl.agora()), viradas: VIRADAS, sugestoes: SUGESTOES, contas: this.nicks() };
  }

  marcarObjetivo(id, nick, sim) {
    this.objetivos = marcar(this.objetivos, String(id), String(nick), !!sim, this.ctl.agora());
    this.mudou.objetivos = true;
    return this.quadro();
  }

  salvarObjetivos(itens) {
    this.objetivos = normalizarObjetivos({ itens, feitos: this.objetivos.feitos });
    this.mudou.objetivos = true;
    return this.quadro();
  }

  condicoes() {
    return condicoesDeObjetivos(this.objetivos, this.nicks(), this.ctl.agora());
  }

  // ---------- Meta de ouro ----------

  meta(nick, alvo) {
    const d = this.ctl.extras.detalhe(nick);
    if (!d.ok) return d;
    const ouro = this.ctl.hub.sessoes.get(nick)?.conta?.gold;
    return metaDeOuro({ ouro, alvo, lucroH: d.custos?.lucroH });
  }

  // ---------- diamantes do Discord ----------

  estadoDosResgates(nick) {
    const s = this.ctl.hub.sessoes.get(nick);
    const sit = this.resgates.situacao[nick] ?? null;
    return {
      ok: true, nick,
      online: s?.status === 'online',
      diamantes: Number(s?.conta?.diamonds) || 0,
      situacao: sit ? { ...sit, texto: TEXTO_SITUACAO[sit.situacao] ?? sit.situacao } : null,
      registros: this.resgates.daConta(nick, 12),
      diamantes30d: this.resgates.diamantesDaConta(nick, this.ctl.agora() - 30 * 86_400_000),
      pendente: !!this.resgates.pendente(nick),
    };
  }

  /** Só do seu toque em Resgatar: o Guardião libera aquele comando uma vez. */
  resgatarCodigo(nick, bruto) {
    const s = this.ctl.hub.sessoes.get(nick);
    if (!s) return { ok: false, motivo: 'conta desconhecida' };
    if (s.status !== 'online') return { ok: false, motivo: 'a conta não está online' };
    const mod = this.ctl.caca.jogo?.mod?.convites ?? null;
    const codigo = normalizarCodigo(bruto, mod);
    if (!codigoValido(codigo, mod)) return { ok: false, motivo: 'o código tem 10 letras e números: copie do #reedem-codes no Discord' };
    if (this.resgates.pendente(nick)) return { ok: false, motivo: 'o último código desta conta ainda está esperando a resposta do jogo' };
    this.ctl.hub.guardiao.autorizar(nick, 'convite.resgatar');
    const d = this.ctl.hub.comando(nick, { t: 'convite.resgatar', codigo });
    if (!d.ok) return d;
    const r = this.resgates.anotarResgate(nick, codigo);
    this.mudou.resgates = true;
    this.ctl.log(`${nick}: código do Discord enviado ao jogo (${r.codigo})`);
    return this.estadoDosResgates(nick);
  }
}
