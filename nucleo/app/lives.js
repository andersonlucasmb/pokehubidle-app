// Lives no app: até 2 lugares da Twitch e 2 da Kick (cada plataforma só paga pontos em 2 ao mesmo tempo),
// com as lives oficiais ao vivo que a conta do jogo informa. Quem vai em cada lugar segue as mesmas regras
// do hub do PC (lives-regras.js). Players de verdade, mudos, só da conta que você entrou na Twitch/Kick.
// Começa desligado: no 4G, cada live gasta dados e bateria. Resgatar recompensas é sempre você.

import { distribuirEntreContas, distribuirLives } from '../lives-regras.js';
import { lerSaldo } from '../pontos.js';
import { diaLocal, limparPorDia, resumoDoPeriodo, somarGanho } from '../pontos-dia.js';
import { definirMeta, normalizarMetas, progressoDaMeta, resgateNoSaldo } from '../painel-extras.js';
import { previsaoDeResgate } from '../recompensas.js';

export const CHAVE_LIVES = 'lives/config.json';
export const CHAVE_PONTOS = 'lives/pontos-dia.json'; // { dia: { 'twitch:canal': [pontos, baús] } }, 120 dias
export const CHAVE_LIVES_EXTRAS = 'lives/extras.json'; // { metas, ultimoResgate, saldos }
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
// 2.1: live aberta sem ganhar ponto há 15 min conta como parada (aviso e "Lives 3/4 contando").
export const LIVE_PARADA_MS = 15 * 60_000;
export const MAX_LIVES_CELULAR = 4;
const NICK = /^[\w.-]{1,40}$/;
const listaDeCanais = (v) => (Array.isArray(v) ? v.filter((c) => typeof c === 'string' && /^[\w.-]{1,40}$/.test(c)).slice(0, 50) : []);

export function normalizarLives(c = {}) {
  const lista = Array.isArray(c.lugares) ? c.lugares : [];
  // Lives em mais de uma conta (2.1): desligado em cada conta até você ligar; cada conta entra na Twitch/Kick dela.
  const contas = Object.fromEntries(Object.entries(c.contas ?? {}).filter(([n, v]) => NICK.test(n) && v === true).slice(0, 3));
  const prioridade = {};
  for (const [dono, v] of Object.entries(c.prioridade ?? {})) {
    if (dono !== '' && !NICK.test(dono)) continue;
    prioridade[dono] = { twitch: listaDeCanais(v?.twitch), kick: listaDeCanais(v?.kick) };
  }
  return {
    ligado: c.ligado === true,
    pegarBau: c.pegarBau !== false,
    contas,
    prioridade,
    permitirMesmoCanal: c.permitirMesmoCanal === true,
    lugares: LUGARES_PADRAO.map((p, i) => {
      const e = lista[i] ?? {};
      const canal = typeof e.canal === 'string' && /^(auto|off|[A-Za-z0-9_-]{1,40})$/.test(e.canal) ? e.canal : p.canal;
      const dono = typeof e.dono === 'string' && NICK.test(e.dono) && contas[e.dono] ? e.dono : '';
      return { plataforma: p.plataforma, canal, qualidade: QUALIDADES.includes(e.qualidade) ? e.qualidade : p.qualidade, dono };
    }),
  };
}

/** Chave dos pontos de um canal: a principal como sempre; outra conta tem saldo próprio, então vai com @conta. */
export const chaveDoCanal = (plataforma, canal, dono = '') => `${plataforma}:${String(canal).toLowerCase()}${dono ? `@${dono}` : ''}`;

/** Live parada: aberta há 15 min ou mais sem ganhar ponto (nem na abertura). */
export function liveParada(e, agora) {
  if (!e?.canal) return false;
  const base = Math.max(e.abertoEm ?? 0, e.ganhouEm ?? 0);
  return !!base && agora - base >= LIVE_PARADA_MS;
}

export class LivesDoApp {
  /** plataforma: { abrir(lugar, plataforma, canal, qualidade), fechar(lugar), ler(lugar, plataforma, pegarBau), entrar(plataforma) } */
  constructor(ctl, { plataforma = null, sortear = Math.random } = {}) {
    this.ctl = ctl;
    this.p = plataforma;
    this.sortear = sortear;
    this.config = normalizarLives();
    this.estado = this.config.lugares.map(() => ({ canal: null, saldo: null, logado: null, baus: 0, ganho: 0, ganhoCanal: 0, ultimaLeitura: 0, problema: null, espera: null }));
    this.porDia = {};
    this.metas = {};
    this.ultimoResgate = null; // { plataforma, canal, pts, em }
    this.saldos = {}; // 'twitch:canal' -> [em, saldo] (a última leitura exata)
    this.subs = { twitch: [], kick: [] }; // canais em que você é inscrito: vêm primeiro no Automático
    this.subsDasContas = {}; // nick -> { twitch, kick } (lives nas outras contas)
    this.perfis = null; // o celular separa o login por conta? (lido do Android uma vez)
    this.mudouPontos = false;
  }

  /** O celular sabe separar o login da Twitch/Kick por conta (perfis da WebView)? */
  async perfisSuportados() {
    if (this.perfis == null) {
      try { this.perfis = !!(await this.p?.perfis?.())?.suportado; } catch { this.perfis = false; }
    }
    return this.perfis;
  }

  subsDe(dono = '') { return dono ? (this.subsDasContas[dono] ??= { twitch: [], kick: [] }) : this.subs; }

  get agora() { return this.ctl.agora(); }
  log(t) { this.ctl.log(t); }

  async carregar() {
    try {
      const c = await this.ctl.armazem.ler(CHAVE_LIVES);
      this.config = normalizarLives(c?.texto ? JSON.parse(c.texto) : {});
    } catch { this.config = normalizarLives(); }
    try {
      const d = await this.ctl.armazem.ler(CHAVE_PONTOS);
      this.porDia = limparPorDia(d?.texto ? JSON.parse(d.texto) : {}, diaLocal(this.agora));
    } catch { this.porDia = {}; }
    try {
      const x = await this.ctl.armazem.ler(CHAVE_LIVES_EXTRAS);
      const e = x?.texto ? JSON.parse(x.texto) : {};
      this.metas = normalizarMetas(e.metas);
      const u = e.ultimoResgate;
      this.ultimoResgate = u && ['twitch', 'kick'].includes(u.plataforma) && Number(u.pts) > 0 ? { plataforma: u.plataforma, canal: String(u.canal).slice(0, 40), pts: Number(u.pts), em: Number(u.em) || 0 } : null;
      const subs = (l) => (Array.isArray(l) ? l.filter((c) => typeof c === 'string' && /^[\w.-]{1,40}$/.test(c)).slice(-50) : []);
      this.subs = { twitch: subs(e.subs?.twitch), kick: subs(e.subs?.kick) };
      this.subsDasContas = Object.fromEntries(Object.entries(e.subsDasContas ?? {}).filter(([n]) => NICK.test(n)).slice(0, 3).map(([n, v]) => [n, { twitch: subs(v?.twitch), kick: subs(v?.kick) }]));
      this.saldos = Object.fromEntries(Object.entries(e.saldos ?? {}).filter(([k, v]) => /^(twitch|kick):[\w.-]{1,40}(@[\w.-]{1,40})?$/.test(k) && Array.isArray(v) && v.every(Number.isFinite)).slice(0, 60));
    } catch { this.metas = {}; }
  }

  async salvarPontos() {
    if (!this.mudouPontos) return;
    this.mudouPontos = false;
    try {
      this.porDia = limparPorDia(this.porDia, diaLocal(this.agora));
      await this.ctl.armazem.gravar(CHAVE_PONTOS, JSON.stringify(this.porDia));
      await this.ctl.armazem.gravar(CHAVE_LIVES_EXTRAS, JSON.stringify({ metas: this.metas, ultimoResgate: this.ultimoResgate, saldos: this.saldos, subs: this.subs, subsDasContas: this.subsDasContas }));
    } catch (e) { this.mudouPontos = true; this.log(`Lives: não gravou os pontos (${e.message})`); }
  }

  // ---------- Pontos por dia, metas por canal e o último resgate (o mesmo do hub) ----------

  /** dias: 7, 30 ou 90; plataforma: 'todas', 'twitch' ou 'kick'. Cada canal com o saldo lido e a meta. */
  pontos({ dias = 30, plataforma = 'todas' } = {}) {
    const d = [7, 30, 90].includes(Number(dias)) ? Number(dias) : 30;
    const pl = ['todas', 'twitch', 'kick'].includes(plataforma) ? plataforma : 'todas';
    const r = resumoDoPeriodo(this.porDia, { dias: d, plataforma: pl, hoje: diaLocal(this.agora) });
    const comMeta = (c) => {
      const saldo = this.saldos[c.canal]?.[1] ?? null;
      const porDia = r.diasComPontos ? c.pts / r.diasComPontos : 0;
      return { ...c, saldo, meta: progressoDaMeta({ meta: this.metas[c.canal], saldo, porDia }) };
    };
    const vistos = new Set(r.porCanal.map((c) => c.canal));
    // Canal com meta mas sem pontos no período também aparece (para ver a meta).
    const soMeta = Object.keys(this.metas).filter((k) => !vistos.has(k) && (pl === 'todas' || k.startsWith(`${pl}:`)))
      .map((k) => ({ canal: k, plataforma: k.split(':')[0], nome: k.split(':')[1], pts: 0, baus: 0 }));
    return { ...r, periodo: d, plataforma: pl, porCanal: [...r.porCanal, ...soMeta].map(comMeta), ultimoResgate: this.ultimoResgate };
  }

  /** Sou sub ★: liga ou desliga o canal na lista da plataforma (no Automático, os seus vêm primeiro). */
  async marcarSub(plataforma, canal, sim, dono = '') {
    const subs = this.subsDe(dono && NICK.test(dono) ? dono : '');
    if (!subs[plataforma] || typeof canal !== 'string' || !/^[\w.-]{1,40}$/.test(canal)) return false;
    const lista = subs[plataforma].filter((c) => c !== canal);
    if (sim) lista.push(canal);
    subs[plataforma] = lista.slice(-50);
    this.mudouPontos = true;
    await this.salvarPontos();
    await this.aplicar();
    return true;
  }

  // Os bônus do PokeIdle que cada plataforma oferece (vêm do estado da conta principal, onde a live é vinculada).
  bonusDasLives() {
    const principal = this.ctl.principal?.() ?? null;
    const sessoes = [...this.ctl.hub.sessoes.values()];
    const s = sessoes.find((x) => x.nick === principal && (x.conta?.twitch || x.conta?.kick)) ?? sessoes.find((x) => x.conta?.twitch || x.conta?.kick);
    const de = (p) => {
      const l = s?.conta?.[p];
      return l ? { recompensas: Array.isArray(l.recompensas) ? l.recompensas : [], minutos: Number(l.minutos) || 60, pct: Number(l.pct) || 0, bonus: l.bonus ?? l.bonusAte ?? {}, pacotes: Array.isArray(l.pacotes) ? l.pacotes : [] } : null;
    };
    return { twitch: de('twitch'), kick: de('kick') };
  }

  async definirMeta(canal, valor) {
    this.metas = definirMeta(this.metas, canal, valor);
    this.mudouPontos = true;
    await this.salvarPontos();
    return this.metas[String(canal).toLowerCase()] ?? null;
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

  async mudar({ ligado, pegarBau, lugar, canal, qualidade, dono, conta, contaLigada, prioridade, permitirMesmoCanal } = {}) {
    const c = structuredClone(this.config);
    if (ligado !== undefined) c.ligado = !!ligado;
    if (pegarBau !== undefined) c.pegarBau = !!pegarBau;
    if (permitirMesmoCanal !== undefined) c.permitirMesmoCanal = !!permitirMesmoCanal;
    // Liga ou desliga as lives numa outra conta (só contas que estão no app; nunca a principal).
    if (typeof conta === 'string' && NICK.test(conta) && contaLigada !== undefined) {
      const principal = this.ctl.principal?.() ?? null;
      if (conta !== principal && this.ctl.hub.sessoes.has(conta)) {
        if (contaLigada) c.contas[conta] = true; else delete c.contas[conta];
        this.log(`Lives de ${conta}: ${contaLigada ? 'ligadas por você' : 'desligadas'}`);
      }
    }
    // Ordem dos canais de uma conta ('' = a principal): { dono, plataforma, lista }.
    if (prioridade && ['twitch', 'kick'].includes(prioridade.plataforma) && (prioridade.dono === '' || NICK.test(prioridade.dono ?? ''))) {
      const atual = c.prioridade[prioridade.dono ?? ''] ?? { twitch: [], kick: [] };
      c.prioridade[prioridade.dono ?? ''] = { ...atual, [prioridade.plataforma]: listaDeCanais(prioridade.lista) };
    }
    if (Number.isInteger(lugar) && c.lugares[lugar]) {
      if (canal !== undefined) c.lugares[lugar].canal = canal;
      if (qualidade !== undefined) c.lugares[lugar].qualidade = qualidade;
      if (dono !== undefined) c.lugares[lugar].dono = typeof dono === 'string' ? dono : '';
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
    // Dono de cada lugar: outra conta só com lives ligadas nela e com o celular separando o login por conta.
    const separa = Object.keys(this.config.contas).length ? await this.perfisSuportados() : false;
    const donoDe = (l) => (separa && l.dono && this.config.contas[l.dono] && this.ctl.hub.sessoes.has(l.dono) ? l.dono : '');
    const lugares = this.config.lugares.map((l, i) => {
      const dono = donoDe(l);
      // Trocou de conta: a live do lugar fecha e abre de novo no login da conta nova.
      return { plataforma: l.plataforma, escolha: { canal: l.canal }, canal: (this.estado[i].dono ?? '') === dono ? this.estado[i].canal : null, dono };
    });
    const plano = ligado ? this.plano(lugares, ao) : lugares.map(() => ({ destino: null }));
    const agora = this.agora;
    for (let i = 0; i < lugares.length; i++) {
      const e = this.estado[i];
      if ((e.dono ?? '') !== lugares[i].dono && e.canal) { await this.p.fechar(i).catch(() => {}); e.canal = null; }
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
          await this.p.abrir(i, lugares[i].plataforma, destino, lugares[i].plataforma === 'twitch' ? QUALIDADE_TWITCH[this.config.lugares[i].qualidade] : this.config.lugares[i].qualidade, lugares[i].dono || null);
          this.log(`${lugares[i].plataforma === 'twitch' ? 'Twitch' : 'Kick'}: lugar ${i + 1} com ${destino}${lugares[i].dono ? ` (conta ${lugares[i].dono})` : ''}`);
        } else {
          await this.p.fechar(i);
          if (e.canal) this.log(`${lugares[i].plataforma === 'twitch' ? 'Twitch' : 'Kick'}: lugar ${i + 1} fechado`);
        }
        Object.assign(e, { canal: destino, dono: lugares[i].dono, saldo: null, ganhoCanal: 0, ultimaLeitura: 0, problema: null, abertoEm: agora, ganhouEm: 0 });
      } catch (erro) {
        e.problema = erro.message;
        this.log(`Lives: lugar ${i + 1} (${erro.message})`);
      }
    }
  }

  // Sem outras contas: as regras de sempre (com a prioridade da principal). Com elas: o canal onde só uma conta é sub
  // fica com ela, e um canal não vai para duas contas, a não ser que você libere.
  plano(lugares, ao) {
    const donos = [...new Set(lugares.map((l) => l.dono))];
    const prioridadeDe = (d) => this.config.prioridade[d] ?? {};
    if (donos.length === 1 && donos[0] === '') return distribuirLives(lugares, ao, { subs: this.subs, prioridade: prioridadeDe('') });
    const ordem = ['', ...donos.filter((d) => d)];
    const grupos = ordem.map((d) => ({ dono: d, lugares: lugares.filter((l) => l.dono === d), subs: this.subsDe(d), prioridade: prioridadeDe(d) }));
    const r = distribuirEntreContas(grupos, ao, { permitirMesmoCanal: this.config.permitirMesmoCanal });
    const fila = Object.fromEntries(grupos.map((g) => [g.dono, [...(r[g.dono] ?? [])]]));
    return lugares.map((l) => fila[l.dono].shift() ?? { destino: null });
  }

  // A cada minuto: aplica a lista ao vivo e lê o saldo e o baú de cada lugar aberto.
  async rodada() {
    await this.aplicar();
    if (!this.p) return;
    const agora = this.agora;
    // No celular quem lê é o lado nativo, a cada minuto, mesmo com o app minimizado: aqui só se conta a fila.
    let fila = null;
    try { fila = this.p.fila ? await this.p.fila(this.config.pegarBau) : null; } catch { fila = null; }
    if (fila) {
      for (const x of fila.sort((a, b) => a.em - b.em)) {
        const i = x.lugar;
        const e = this.estado[i];
        if (!e?.canal || String(e.canal).toLowerCase() !== String(x.canal).toLowerCase() || x.em - (e.abertoEm ?? 0) < 15_000) continue;
        e.ultimaLeitura = x.em;
        this.processarLeitura(i, x.r, x.em);
      }
      return;
    }
    for (let i = 0; i < this.estado.length; i++) {
      const e = this.estado[i];
      if (!e.canal || agora - (e.abertoEm ?? 0) < 15_000 || agora - e.ultimaLeitura < LER_A_CADA_MS - 2000) continue;
      e.ultimaLeitura = agora;
      let r = null;
      try { r = await this.p.ler(i, this.config.lugares[i].plataforma, this.config.pegarBau); } catch (erro) { e.problema = erro.message; continue; }
      this.processarLeitura(i, r, agora);
    }
  }

  /** Uma leitura do chat (saldo, baú, logado) feita em `quando`: soma os pontos, anota baú e resgate. */
  processarLeitura(i, r, quando) {
    const e = this.estado[i];
    if (!r || !e) return;
    e.logado = !!r.logado;
    const plat = this.config.lugares[i].plataforma;
    const k = chaveDoCanal(plat, e.canal, e.dono ?? '');
    if (r.bau) { e.baus++; this.log(`Twitch ${e.canal}: baú coletado`); }
    const saldo = lerSaldo(r.saldo);
    if (saldo == null) { e.problema = r.logado ? 'saldo não encontrado no chat' : `entre na ${plat === 'twitch' ? 'Twitch' : 'Kick'} em Lives`; return; }
    const exato = !/mil|k|m/i.test(String(r.saldo));
    let pts = 0;
    if (e.saldo != null && e.saldoExato && exato && saldo > e.saldo) { pts = saldo - e.saldo; e.ganho += pts; e.ganhoCanal += pts; }
    if (pts > 0) { somarGanho(this.porDia, { dia: diaLocal(quando), canal: k, pts, bau: !!r.bau }); this.mudouPontos = true; e.ganhouEm = quando; }
    // Resgate: o saldo exato caiu 100+ entre duas leituras próximas (o resgate é sempre você, no chat).
    if (exato) {
      const resgate = resgateNoSaldo(this.saldos[k], [quando, saldo]);
      if (resgate) { this.ultimoResgate = { plataforma: plat, canal: e.canal, pts: resgate.pts, em: quando, ...(e.dono ? { dono: e.dono } : {}) }; this.log(`${plat === 'twitch' ? 'Twitch' : 'Kick'} ${e.canal}: resgate de ${resgate.pts} pontos`); }
      this.saldos[k] = [quando, saldo];
      this.mudouPontos = true;
    }
    e.saldo = saldo;
    e.saldoExato = exato;
    e.problema = null;
  }

  /** Contar com o app minimizado (só no celular): a permissão de "Sobrepor a outros apps". */
  async fundo() {
    try { return (await this.p?.fundo?.()) ?? null; } catch { return null; }
  }

  async pedirFundo() {
    try { await this.p?.pedirFundo?.(); } catch { /* sem a tela de ajustes */ }
  }

  async entrar(plataforma, dono = '') {
    if (!this.p) return;
    const d = dono && NICK.test(dono) && this.config.contas[dono] && (await this.perfisSuportados()) ? dono : null;
    await this.p.entrar(plataforma === 'twitch' ? 'twitch' : 'kick', d);
    for (const e of this.estado) e.ultimaLeitura = 0;
  }

  resumo() {
    const ao = this.aoVivo();
    const bonus = this.bonusDasLives();
    const agora = this.agora;
    const principal = this.ctl.principal?.() ?? null;
    const abertas = this.estado.filter((e) => e.canal);
    return {
      ligado: this.config.ligado,
      pegarBau: this.config.pegarBau,
      ultimoResgate: this.ultimoResgate,
      // "Lives 3/4 contando": abertas que ganharam ponto nos últimos 15 min (ou abriram há menos que isso).
      contando: abertas.filter((e) => !liveParada(e, agora)).length,
      abertas: abertas.length,
      perfis: this.perfis,
      permitirMesmoCanal: this.config.permitirMesmoCanal,
      prioridade: this.config.prioridade,
      // Outras contas do app (a principal fica de fora): quais têm lives ligadas.
      contas: [...this.ctl.hub.sessoes.keys()].filter((n) => n !== principal).map((nick) => ({ nick, ligada: !!this.config.contas[nick], subs: this.subsDe(nick) })),
      hoje: resumoDoPeriodo(this.porDia, { dias: 1, hoje: diaLocal(this.agora) }).total,
      aoVivo: ao,
      subs: this.subs,
      lugares: this.config.lugares.map((l, i) => {
        const { canal: tocando, ...e } = this.estado[i];
        const horas = tocando && e.abertoEm ? (this.agora - e.abertoEm) / 3_600_000 : 0;
        const k = tocando ? chaveDoCanal(l.plataforma, tocando, e.dono ?? '') : null;
        const meta = k ? progressoDaMeta({ meta: this.metas[k], saldo: e.saldo, porDia: null }) : null;
        const porH = horas >= 1 / 6 ? e.ganhoCanal / horas : null;
        const info = bonus[l.plataforma];
        const resgate = info && tocando ? previsaoDeResgate({ recompensas: info.recompensas, saldo: e.saldo, pontosH: porH, plataforma: l.plataforma, bonusAte: info.bonus, comBau: this.config.pegarBau, agora: this.agora, pacotes: info.pacotes }) : [];
        const parada = liveParada({ ...e, canal: tocando }, agora);
        return { ...e, ...l, tocando, indice: i, porH, meta, resgate, minutosDoBonus: info?.minutos ?? null, pctDoBonus: info?.pct ?? null, sub: !!tocando && this.subsDe(e.dono ?? '')[l.plataforma].includes(tocando), parada, paradaMin: parada ? Math.floor((agora - Math.max(e.abertoEm ?? 0, e.ganhouEm ?? 0)) / 60_000) : 0 };
      }),
    };
  }

  async encerrar() {
    if (!this.p) return;
    for (let i = 0; i < this.estado.length; i++) if (this.estado[i].canal) await this.p.fechar(i).catch(() => {});
  }
}
