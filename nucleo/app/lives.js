// Lives no app: até 2 lugares da Twitch e 2 da Kick (cada plataforma só paga pontos em 2 ao mesmo tempo),
// com as lives oficiais ao vivo que a conta do jogo informa. Quem vai em cada lugar segue as mesmas regras
// do hub do PC (lives-regras.js). Players de verdade, mudos, só da conta que você entrou na Twitch/Kick.
// Começa desligado: no 4G, cada live gasta dados e bateria. Resgatar recompensas é sempre você.

import { distribuirLives } from '../lives-regras.js';
import { lerSaldo } from '../pontos.js';

export const CHAVE_LIVES = 'lives/config.json';
export const QUALIDADES = ['160p', '360p', '480p'];
const QUALIDADE_TWITCH = { '160p': '160p30', '360p': '360p30', '480p': '480p30' };
export const LUGARES_PADRAO = Object.freeze([
  { plataforma: 'twitch', canal: 'auto', qualidade: '160p' },
  { plataforma: 'twitch', canal: 'off', qualidade: '160p' },
  { plataforma: 'kick', canal: 'auto', qualidade: '160p' },
  { plataforma: 'kick', canal: 'off', qualidade: '160p' },
]);
export const ESPERA_KICK_MS = [30_000, 120_000];
const LER_A_CADA_MS = 60_000;

export function normalizarLives(c = {}) {
  const lista = Array.isArray(c.lugares) ? c.lugares : [];
  return {
    ligado: c.ligado === true,
    pegarBau: c.pegarBau !== false,
    lugares: LUGARES_PADRAO.map((p, i) => {
      const e = lista[i] ?? {};
      const canal = typeof e.canal === 'string' && /^(auto|off|[A-Za-z0-9_-]{1,40})$/.test(e.canal) ? e.canal : p.canal;
      return { plataforma: p.plataforma, canal, qualidade: QUALIDADES.includes(e.qualidade) ? e.qualidade : p.qualidade };
    }),
  };
}

export class LivesDoApp {
  /** plataforma: { abrir(lugar, plataforma, canal, qualidade), fechar(lugar), ler(lugar, plataforma, pegarBau), entrar(plataforma) } */
  constructor(ctl, { plataforma = null, sortear = Math.random } = {}) {
    this.ctl = ctl;
    this.p = plataforma;
    this.sortear = sortear;
    this.config = normalizarLives();
    this.estado = this.config.lugares.map(() => ({ canal: null, saldo: null, logado: null, baus: 0, ganho: 0, ultimaLeitura: 0, problema: null, espera: null }));
  }

  get agora() { return this.ctl.agora(); }
  log(t) { this.ctl.log(t); }

  async carregar() {
    try {
      const c = await this.ctl.armazem.ler(CHAVE_LIVES);
      this.config = normalizarLives(c?.texto ? JSON.parse(c.texto) : {});
    } catch { this.config = normalizarLives(); }
  }

  async salvar() {
    try { await this.ctl.armazem.gravar(CHAVE_LIVES, JSON.stringify(this.config)); } catch (e) { this.log(`Lives: não gravou (${e.message})`); }
  }

  // Oficiais ao vivo segundo a conta do jogo (a principal primeiro; a primeira que tiver a lista).
  aoVivo() {
    const principal = this.ctl.principal?.() ?? null;
    const contas = [...this.ctl.hub.sessoes.values()].map((s) => s.resumo()).sort((a, b) => (b.nick === principal) - (a.nick === principal));
    const c = contas.find((x) => x.lives?.twitch || x.lives?.kick);
    return {
      twitch: (c?.lives?.twitch?.aoVivo ?? []).filter((o) => o.canal),
      kick: (c?.lives?.kick?.aoVivo ?? []).filter((o) => o.canal),
    };
  }

  async mudar({ ligado, pegarBau, lugar, canal, qualidade } = {}) {
    const c = structuredClone(this.config);
    if (ligado !== undefined) c.ligado = !!ligado;
    if (pegarBau !== undefined) c.pegarBau = !!pegarBau;
    if (Number.isInteger(lugar) && c.lugares[lugar]) {
      if (canal !== undefined) c.lugares[lugar].canal = canal;
      if (qualidade !== undefined) c.lugares[lugar].qualidade = qualidade;
    }
    const antes = this.config;
    this.config = normalizarLives(c);
    await this.salvar();
    if (antes.ligado !== this.config.ligado) this.log(`Lives ${this.config.ligado ? 'ligadas' : 'desligadas'}`);
    // Qualidade nova: reabre a live do lugar.
    if (Number.isInteger(lugar) && qualidade !== undefined && antes.lugares[lugar]?.qualidade !== this.config.lugares[lugar].qualidade) this.estado[lugar].canal = null;
    await this.aplicar();
    return this.resumo();
  }

  // Abre, troca ou fecha as lives de cada lugar conforme a escolha e a lista ao vivo.
  async aplicar() {
    if (!this.p) return;
    const ao = this.aoVivo();
    const ligado = this.config.ligado && [...this.ctl.hub.sessoes.values()].some((s) => s.status === 'online');
    const lugares = this.config.lugares.map((l, i) => ({ plataforma: l.plataforma, escolha: { canal: l.canal }, canal: this.estado[i].canal }));
    const plano = ligado ? distribuirLives(lugares, ao) : lugares.map(() => ({ destino: null }));
    const agora = this.agora;
    for (let i = 0; i < lugares.length; i++) {
      const e = this.estado[i];
      let destino = plano[i].destino ?? null;
      // Kick no automático: espera sorteada antes de abrir, para as trocas não saírem todas juntas.
      if (destino && lugares[i].plataforma === 'kick' && lugares[i].escolha.canal === 'auto' && destino !== e.canal) {
        if (e.espera?.canal !== destino) {
          const ms = Math.round(ESPERA_KICK_MS[0] + this.sortear() * (ESPERA_KICK_MS[1] - ESPERA_KICK_MS[0]));
          e.espera = { canal: destino, ate: agora + ms };
          this.log(`Kick: ${destino} abre em ${Math.round(ms / 1000)} s (espera do automático)`);
        }
        if (agora < e.espera.ate) destino = e.canal && ao.kick.some((o) => o.canal === e.canal) ? e.canal : null;
        else e.espera = null;
      } else if (!destino || destino === e.canal) e.espera = null;
      if (destino === e.canal) continue;
      try {
        if (destino) {
          await this.p.abrir(i, lugares[i].plataforma, destino, lugares[i].plataforma === 'twitch' ? QUALIDADE_TWITCH[this.config.lugares[i].qualidade] : this.config.lugares[i].qualidade);
          this.log(`${lugares[i].plataforma === 'twitch' ? 'Twitch' : 'Kick'}: lugar ${i + 1} com ${destino}`);
        } else {
          await this.p.fechar(i);
          if (e.canal) this.log(`${lugares[i].plataforma === 'twitch' ? 'Twitch' : 'Kick'}: lugar ${i + 1} fechado`);
        }
        Object.assign(e, { canal: destino, saldo: null, ultimaLeitura: 0, problema: null, abertoEm: agora });
      } catch (erro) {
        e.problema = erro.message;
        this.log(`Lives: lugar ${i + 1} (${erro.message})`);
      }
    }
  }

  // A cada minuto: aplica a lista ao vivo e lê o saldo e o baú de cada lugar aberto.
  async rodada() {
    await this.aplicar();
    if (!this.p) return;
    const agora = this.agora;
    for (let i = 0; i < this.estado.length; i++) {
      const e = this.estado[i];
      if (!e.canal || agora - (e.abertoEm ?? 0) < 15_000 || agora - e.ultimaLeitura < LER_A_CADA_MS - 2000) continue;
      e.ultimaLeitura = agora;
      let r = null;
      try { r = await this.p.ler(i, this.config.lugares[i].plataforma, this.config.pegarBau); } catch (erro) { e.problema = erro.message; continue; }
      if (!r) continue;
      e.logado = !!r.logado;
      if (r.bau) { e.baus++; this.log(`Twitch ${e.canal}: baú coletado`); }
      const saldo = lerSaldo(r.saldo);
      if (saldo == null) { e.problema = r.logado ? 'saldo não encontrado no chat' : `entre na ${this.config.lugares[i].plataforma === 'twitch' ? 'Twitch' : 'Kick'} em Lives`; continue; }
      const exato = !/mil|k|m/i.test(String(r.saldo));
      if (e.saldo != null && e.saldoExato && exato && saldo > e.saldo) e.ganho += saldo - e.saldo;
      e.saldo = saldo;
      e.saldoExato = exato;
      e.problema = null;
    }
  }

  async entrar(plataforma) {
    if (!this.p) return;
    await this.p.entrar(plataforma === 'twitch' ? 'twitch' : 'kick');
    for (const e of this.estado) e.ultimaLeitura = 0;
  }

  resumo() {
    const ao = this.aoVivo();
    return {
      ligado: this.config.ligado,
      pegarBau: this.config.pegarBau,
      aoVivo: ao,
      lugares: this.config.lugares.map((l, i) => {
        const { canal: tocando, ...e } = this.estado[i];
        return { ...e, ...l, tocando, indice: i };
      }),
    };
  }

  async encerrar() {
    if (!this.p) return;
    for (let i = 0; i < this.estado.length; i++) if (this.estado[i].canal) await this.p.fechar(i).catch(() => {});
  }
}
