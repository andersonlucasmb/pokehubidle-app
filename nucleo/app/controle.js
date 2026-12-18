// O "miolo" do app de celular: liga as contas, guarda as preferências no armazém do aparelho e roda o farm
// (reabastecer de poções e bolas, volta à hunt depois do nocaute), os avisos e as lives. As telas só leem
// daqui e pedem ações. Mercado, galeria, Passe, chocadeira e o resto ficam no hub do PC.
// Regras que valem aqui como no hub: troca de hunt só com o seu toque (fora a volta depois do
// nocaute), diamantes e gemas nunca são gastos, todo comando passa pelo Guardião.

import { Emissor } from '../emissor.js';
import { Hub } from '../hub.js';
import { ConsultaDeHunt } from '../hunt/consulta.js';
import {
  CONFIG_PADRAO as REAB_PADRAO, ESPERA_CONFIRMACAO_MS, FALHAS_PARA_DESLIGAR,
  diaDe, estoqueDe, normalizarConfig, opcoesDeCompra, planejar, precoDe, projecaoDoDia, validarRegras,
} from '../reabastecer.js';
import { VoltaAposDesmaio } from '../volta-hunt.js';
import { AvisosDeEventos } from '../avisos-eventos.js';
import { PREFS_PADRAO, TIPOS_AVISO, Vigia, condicoesDoHub, normalizarPrefs } from '../avisos.js';
import { AbatesParados } from '../painel-extras.js';
import { custosDaSessao, inventario } from '../conta-extras.js';
import { textoDoAvisoVpn } from '../vpn.js';
import { relogiosDaConta } from '../relogios.js';
import { precisaLerTermos, termosPendentes } from '../torre-guerra.js';
import { avisoDeMensagem } from '../avisos-eventos.js';
import { LivesDoApp } from './lives.js';
import { ExtrasDoApp } from './extras.js';
import { Telinhas } from './telinha.js';
import { IconesDoApp } from './icones-app.js';
import { infoVip, pedidoParaCopiar, conferirMudanca, estadoAutomacoes, pacoteAutoSet } from '../automacoes.js';
import { tetoDaConta } from '../teto.js';
import { catalogoDeDropsRaros } from '../drops-raros.js';
import { LER_ONLINE_A_CADA_MS, lerOnline, limparOnlineUnicos } from '../online.js';
import { REGRAS, REGRAS_VERSAO, regrasAceitas } from '../regras.js';

export const CHAVES = Object.freeze({
  reab: 'prefs/reabastecer.json',
  prefs: 'prefs/app.json',
  avisados: 'prefs/avisados.json',
});

// O que roda no celular: o farm das contas, as lives, o reabastecer e o essencial para avisos e Termos.
export const RODADAS = Object.freeze(['Reabastecer', 'Volta à hunt', 'Avisos', 'Lives', 'Atividade', 'Leituras do jogo', 'Online']);

// Tipos de aviso do app (os de mercado, Passe, chocadeira e afins ficam no hub do PC).
export const TIPOS_DO_APP = ['conta', 'captcha', 'teto', 'vpn', 'estoque', 'reabastecer', 'shiny', 'drop', 'desmaio', 'lives', 'evento', 'prey', 'termos', 'mensagem'];
// Rodadas que mandam comando para o jogo: com Parar tudo ligado, nem tentam.
const RODADAS_COM_ACAO = new Set(['Reabastecer', 'Volta à hunt']);
export const ROTULOS_AVISO = Object.fromEntries(TIPOS_AVISO);

const ESPERA = (ms) => new Promise((ok) => setTimeout(ok, ms));
const lerJson = async (armazem, chave, padrao) => {
  try {
    const c = await armazem.ler(chave);
    return c?.texto ? JSON.parse(c.texto) : padrao;
  } catch { return padrao; }
};

export class Controle extends Emissor {
  /**
   * armazem: { ler, gravar, apagar, chaves } da plataforma · buscar: fetch da plataforma (dados do jogo)
   * config: montarConfig(...) · relogio: { agora, setInterval, clearInterval } (os testes trocam)
   */
  constructor({ armazem, buscar, config, relogio = {}, plataformaLives = null, principal = null }) {
    super();
    this.armazem = armazem;
    this.buscar = buscar;
    this.principal = principal ?? (() => [...this.hub.sessoes.keys()][0] ?? null);
    this.agora = relogio.agora ?? (() => Date.now());
    this.setInterval = relogio.setInterval ?? ((f, ms) => setInterval(f, ms));
    this.clearInterval = relogio.clearInterval ?? ((t) => clearInterval(t));
    this.esperar = relogio.esperar ?? ESPERA;
    this.hub = new Hub({ config });
    this.caca = new ConsultaDeHunt({ armazem, buscar, log: (t) => this.log(t) });
    this.volta = new VoltaAposDesmaio();
    this.eventos = new AvisosDeEventos();
    this.parados = new AbatesParados();
    this.semAbates = new Map();
    this.vigia = new Vigia();
    this.prefs = normalizarPrefs(PREFS_PADRAO);
    this.reab = { config: normalizarConfig(REAB_PADRAO), gasto: {}, historico: [] };
    this.reabPendentes = new Map();
    this.reabFalhas = new Map();
    this.reabAvisos = new Map();
    this.vpn = { ativa: false, avisadaEm: 0 };
    this.online = null; // { online, versao, em } do /saude do jogo
    this.onlineUnicos = null;
    this.catalogoDrops = catalogoDeDropsRaros(null);
    this.avisadosDoJogo = new Set();
    this.timers = [];
    this.ligarEventos();
    this.lives = new LivesDoApp(this, { plataforma: plataformaLives });
    this.extras = new ExtrasDoApp(this);
    this.telinhas = new Telinhas();
    this.icones = new IconesDoApp(this);
  }

  log(texto) { this.emit('log', texto); }

  ligarEventos() {
    const h = this.hub;
    h.on('log', (t) => this.log(t));
    h.on('status', (e) => this.emit('status', e));
    h.on('token', (e) => this.emit('token', e));
    // Verificação de humano: avisa na hora (sem esperar a rodada) e redesenha o cartão.
    h.on('captcha', () => { this.rodada('Avisos', () => this.rodadaAvisos()); this.emit('mudou', {}); });
    h.on('onlineUnicos', ({ dados }) => { const d = limparOnlineUnicos(dados, this.agora()) ?? dados; if (d) { this.onlineUnicos = d; this.emit('online', {}); } });
    h.on('welcome', ({ nick, mensagem }) => {
      this.caca.guardarWelcome(nick, mensagem);
      // Drops raros: os ids das peças de TM e dos fragmentos de Mega vêm do welcome; os desligados, das preferências.
      this.catalogoDrops = catalogoDeDropsRaros(mensagem);
      this.eventos.mudarDrops(this.catalogoDrops, this.prefs.dropsDesligados);
      this.caca.dadosDoJogo().then(() => this.emit('icones', {})).catch((e) => this.log(`Onde caçar: não consegui baixar os dados do jogo (${e.message})`));
      this.emit('mudou', { nick });
    });
    h.on('evento', ({ nick, evento }) => {
      this.volta.anotarEvento(nick, evento, this.agora());
      const t = this.telinhas.anotar(nick, evento, this.agora());
      if (t.mudou) this.emit('telinha', { nick, brilhou: t.brilhou });
      if (evento?.k === 'centro' && evento.motivo === 'morte') this.log(`${nick}: time nocauteado, foi para o Centro Pokémon`);
      if (evento?.k === 'xpPerdido' && Number(evento.qtd) > 0) this.log(`${nick}: perdeu ${Number(evento.qtd).toLocaleString('pt-BR')} de XP do treinador no nocaute`);
      try {
        const aviso = this.eventos.aoEvento(nick, evento, this.agora(), (id) => this.nomeDoItem(nick, id));
        if (aviso) this.avisar(aviso);
      } catch (e) { this.log(`Avisos: ${e.message}`); }
    });
    h.on('mensagem', (m) => {
      try {
        const aviso = avisoDeMensagem(m.nick, m);
        if (aviso) this.avisar(aviso);
      } catch (e) { this.log(`Avisos: ${e.message}`); }
    });
  }

  nomeDoItem(nick, id) {
    const lista = this.caca.catalogos(nick)?.itens?.itensDoJogo ?? [];
    const i = lista.find((x) => Number(x?.id ?? x?.itemId) === Number(id));
    return i?.name ?? i?.nome ?? null;
  }

  // ---------- preferências ----------

  async carregar() {
    const r = await lerJson(this.armazem, CHAVES.reab, null);
    if (r) this.reab = { config: normalizarConfig(r.config ?? REAB_PADRAO), gasto: r.gasto ?? {}, historico: Array.isArray(r.historico) ? r.historico.slice(0, 50) : [] };
    const p = await lerJson(this.armazem, CHAVES.prefs, null);
    if (p) this.prefs = normalizarPrefs(p);
    this.eventos.mudarDrops(this.catalogoDrops, this.prefs.dropsDesligados);
    this.vigia = new Vigia({ avisados: await lerJson(this.armazem, CHAVES.avisados, {}) });
    await this.lives.carregar();
    await this.extras.carregar();
  }

  async salvarReab() {
    try { await this.armazem.gravar(CHAVES.reab, JSON.stringify(this.reab)); } catch (e) { this.log(`Reabastecer: não gravou (${e.message})`); }
  }

  async salvarPrefs() {
    try { await this.armazem.gravar(CHAVES.prefs, JSON.stringify(this.prefs)); } catch (e) { this.log(`Preferências: não gravou (${e.message})`); }
  }

  async mudarPrefs({ avisosLigado, tipo, tipoLigado, voltaHunt, drop, dropLigado, todosDrops, campo, campoLigado, regrasLidas } = {}) {
    const p = structuredClone(this.prefs);
    if (avisosLigado !== undefined) p.avisos.ligado = !!avisosLigado;
    if (tipo && Object.hasOwn(p.avisos.tipos, tipo)) p.avisos.tipos[tipo] = !!tipoLigado;
    if (voltaHunt !== undefined) p.voltaHunt = { ligado: !!voltaHunt };
    // Drops raros: os que não avisam (todos avisam até você desmarcar).
    if (drop != null && /^\d{1,9}$/.test(String(drop))) { if (dropLigado) delete p.dropsDesligados[drop]; else p.dropsDesligados[drop] = false; }
    if (todosDrops !== undefined) p.dropsDesligados = todosDrops ? {} : Object.fromEntries(this.catalogoDrops.map((d) => [d.id, false]));
    // Campos do cartão da conta.
    if (campo && Object.hasOwn(p.cartao.campos, campo)) p.cartao.campos[campo] = !!campoLigado;
    if (regrasLidas) p.regras = { aceitas: REGRAS_VERSAO };
    this.prefs = normalizarPrefs(p);
    this.eventos.mudarDrops(this.catalogoDrops, this.prefs.dropsDesligados);
    await this.salvarPrefs();
    return this.prefs;
  }

  /** As regras do jogo (primeira abertura e ao adicionar conta). */
  regras() { return { lista: REGRAS, versao: REGRAS_VERSAO, aceitas: regrasAceitas(this.prefs.regras?.aceitas) }; }

  /** Drops raros: a lista do jogo e quais avisam. */
  drops() { return this.catalogoDrops.map((d) => ({ ...d, nome: this.nomeDoItem(this.principal?.(), d.id) || d.nome, avisa: this.prefs.dropsDesligados?.[d.id] !== false })); }

  // ---------- treinadores online (o número do canto da tela do jogo; /saude é público) ----------

  async lerOnline() {
    try {
      const o = await lerOnline({ buscar: this.buscar, agora: this.agora() });
      if (o) { this.online = o; this.emit('online', {}); }
    } catch { /* sem rede */ }
  }

  /** Detalhes (pessoas únicas, recorde): o mesmo pedido da janela do jogo, por uma conta online, no máximo 1 por minuto. */
  detalhesOnline() {
    if (this.onlineUnicos && this.agora() - this.onlineUnicos.em < 60_000) return { ok: true, dados: this.onlineUnicos };
    const s = [...this.hub.sessoes.values()].find((x) => x.status === 'online' && !x.captcha);
    if (!s) return { ok: false, motivo: 'nenhuma conta online' };
    const d = this.hub.comando(s.nick, { t: 'online.unicos' });
    return d.ok ? { ok: true, pedido: true, dados: this.onlineUnicos } : d;
  }

  // ---------- aplicar em todas as contas (as automações do jogo de uma conta para as outras online) ----------

  aplicarAutomacoesEmTodas(nick) {
    const origem = this.hub.sessoes.get(nick)?.conta?.automation;
    if (!origem) return { ok: false, motivo: 'a conta ainda não mandou o estado' };
    const resultado = [];
    for (const [outro, s] of this.hub.sessoes) {
      if (outro === nick) continue;
      if (s.status !== 'online' || !s.conta) { resultado.push({ nick: outro, ok: false, motivo: 'desconectada' }); continue; }
      const atual = estadoAutomacoes(s.conta, this.extras.catalogoDeAutomacoes(outro));
      const validos = { bolas: new Set(atual.bolas.map((b) => b.id)), revives: new Set(atual.revive.itens.map((i) => i.id)), pocoes: new Set(atual.pocao.itens.map((i) => i.id)) };
      const c = conferirMudanca(pedidoParaCopiar(origem, { vipDestino: atual.vip.ativo, validos }), { vip: atual.vip.ativo, validos });
      if (!c.ok) { resultado.push({ nick: outro, ok: false, motivo: c.motivo }); continue; }
      const d = this.hub.comando(outro, pacoteAutoSet(s.conta.automation, c.patch));
      resultado.push({ nick: outro, ok: d.ok, motivo: d.motivo, semBola: !atual.vip.ativo });
    }
    this.log(`Automações de ${nick} copiadas para: ${resultado.filter((r) => r.ok).map((r) => r.nick).join(', ') || 'nenhuma conta'}`);
    return { ok: true, resultado };
  }

  /** Todas na conexão leve: retoma as contas pausadas (a aberta em outro lugar fica como está). */
  todasNaConexaoLeve() {
    const retomadas = [];
    const puladas = [];
    for (const [nick, s] of this.hub.sessoes) {
      if (s.status === 'online' || s.status === 'conectando') continue;
      if (s.status === 'aberta-em-outro-lugar' || s.captcha) { puladas.push({ nick, motivo: s.captcha ? 'verificação de humano pendente' : 'aberta em outro lugar' }); continue; }
      if (!['pausada', 'parada'].includes(s.status)) continue;
      if (this.retomar(nick)) retomadas.push(nick);
    }
    this.log(`Todas na conexão leve: ${retomadas.join(', ') || 'nenhuma precisava'}`);
    return { retomadas, puladas };
  }

  // ---------- contas ----------

  iniciar(contas) {
    this.hub.carregar(contas);
    this.hub.iniciar();
    this.icones.carregar();
    this.timers.push(
      this.setInterval(() => this.rodada('Reabastecer', () => this.rodadaReabastecer()), 30_000),
      this.setInterval(() => this.rodada('Volta à hunt', () => this.rodadaVoltaHunt()), 2_000),
      this.setInterval(() => this.rodada('Avisos', () => this.rodadaAvisos()), 30_000),
      this.setInterval(() => this.rodada('Leituras do jogo', () => this.rodadaLeiturasDoJogo()), 60_000),
      this.setInterval(() => this.rodada('Lives', async () => { await this.lives.rodada(); await this.lives.salvarPontos(); }), 60_000),
      this.setInterval(() => this.rodada('Atividade', () => this.extras.salvar()), 30_000),
      this.setInterval(() => this.rodada('Online', () => this.lerOnline()), LER_ONLINE_A_CADA_MS),
    );
    this.rodada('Online', () => this.lerOnline());
  }

  rodada(nome, f) {
    if (this.parado && RODADAS_COM_ACAO.has(nome)) return;
    try {
      const r = f();
      if (r?.catch) r.catch((e) => this.log(`${nome}: ${e.message}`));
    } catch (e) { this.log(`${nome}: ${e.message}`); }
  }

  // ---------- Parar tudo (o mesmo do hub: nenhum comando sai para o jogo até você liberar) ----------

  get parado() { return !!this.hub.guardiao.parado; }

  pararTudo(motivo = 'parado por você no app') {
    this.hub.pararTudo(motivo);
    this.avisar({ tipo: 'conta', titulo: 'Parar tudo ligado', texto: 'Nenhum comando sai para o jogo até você tocar em Retomar.' }, { forcar: true });
    this.emit('parado', { parado: true });
  }

  liberar() {
    this.hub.liberar();
    this.log('Parar tudo desligado: os comandos voltam a sair');
    this.emit('parado', { parado: false });
  }

  encerrar() {
    this.extras.salvar();
    this.lives?.salvarPontos?.();
    this.lives.encerrar();
    for (const t of this.timers) this.clearInterval(t);
    this.timers = [];
    this.hub.encerrar();
  }

  conferirNovaConta(nick) {
    const outras = [...this.hub.sessoes.keys()].filter((n) => n !== nick);
    return this.hub.guardiao.conferirContas(outras.map((n) => ({ nick: n })).concat([{ nick }]));
  }

  adicionar(conta) {
    this.hub.adicionar(conta);
    // Conta nova entra com o reabastecer igual ao das outras (regras e limites valem para todas).
    if (this.reab.config.ativo && !this.reab.config.contas?.includes(conta.nick) && this.reab.config.contas?.length === this.hub.sessoes.size - 1) {
      this.reab.config = { ...this.reab.config, contas: [...(this.reab.config.contas ?? []), conta.nick] };
      this.salvarReab();
    }
  }

  remover(nick) { return this.hub.remover(nick); }
  pausar(nick) { return this.hub.acaoConta(nick, 'pausar'); }
  retomar(nick) { return this.hub.acaoConta(nick, 'retomar'); }

  // O que o cartão de cada conta mostra.
  cartoes() {
    const agora = this.agora();
    const novos = this.extras.atividade().porConta;
    return [...this.hub.sessoes.values()].map((s) => {
      const r = s.resumo();
      const c = s.conta ?? {};
      const cat = this.caca.catalogos(s.nick);
      const horas = s.msOnline(agora) / 3_600_000;
      let est = null;
      try {
        const inv = inventario(c, cat, s.metricas, horas, agora);
        const pocao = inv.pocoes.find((x) => x.automatico) ?? inv.pocoes[0];
        est = {
          pocoes: inv.resumo.pocoes, bolas: inv.resumo.bolas, revives: inv.resumo.revives,
          pocaoNome: pocao?.nome ?? null, bolaNome: inv.bolas[0]?.nome ?? null, temEstoque: inv.temEstoque,
        };
      } catch { est = null; }
      const hunt = this.caca.porConta.get(s.nick)?.hunts.find((x) => x.slug === c.huntSlug);
      return {
        nick: s.nick, status: r.status, rotulo: r.rotulo, motivo: r.motivo,
        nivel: r.nivel, nivelPct: r.nivelPct, ativo: r.ativo,
        hunt: c.huntSlug ? { slug: c.huntSlug, nome: hunt?.nome ?? c.huntSlug.replace(/[-_]/g, ' ') } : null,
        noCentro: !!c.noCentro,
        ouro: r.ouro, gemas: r.gemas, diamantes: r.diamantes,
        ritmo: r.ritmo, msOnline: r.msOnline, quedas: r.quedas,
        estoque: est,
        reabLigado: this.reabLigadoPara(s.nick),
        semAbatesMin: this.semAbates.get(s.nick) ?? 0,
        relogios: this.relogios(s).slice(0, 4),
        vip: s.conta ? infoVip(s.conta, agora) : null,
        estoqueBruto: est ? { pocoes: est.pocoes, bolas: est.bolas } : null,
        telinha: this.telinhas.de(s.nick),
        capturas: { total: Number(s.metricas?.capturas) || 0, shinies: Number(s.metricas?.shinies) || 0, porH: horas >= 0.05 ? (Number(s.metricas?.capturas) || 0) / horas : null },
        avisosNovos: novos[s.nick] ?? 0,
        // 2.1: verificação de humano, Depot/Coleção e a equipe em campo (com quem desmaiou).
        captcha: r.captcha ?? null,
        teto: r.teto ?? null,
        equipe: r.equipe ?? [],
        custos: (() => { try { const x = custosDaSessao({ metricas: s.metricas, catalogos: cat, horas }); return { custoH: x.custoH, lucroH: x.lucroH }; } catch { return null; } })(),
      };
    });
  }

  // ---------- relógios (leituras; nada é gasto) ----------

  relogios(s, agora = this.agora()) {
    try {
      return relogiosDaConta(s.conta, { ovos: this.caca.jogo?.mod?.chocadeira?.OVO_POR_ID, modTorre: this.caca.jogo?.mod?.torre, torre: s.torre, guerra: s.conta?.guild?.id != null ? s.guerra : null }, agora)
        .filter((r) => (r.ate || r.pronto || r.livre) && r.grupo !== 'Lives' && r.nome !== 'VIP')
        .sort((a, b) => (b.pronto - a.pronto) || (!!b.livre - !!a.livre) || ((a.ate ?? Infinity) - (b.ate ?? Infinity)));
    } catch { return []; }
  }

  // Termos a cada 6 h (só leitura): avisa quando a conta precisa aceitar a versão nova no jogo.
  async rodadaLeiturasDoJogo() {
    if (this.hub.guardiao.parado) return;
    const agora = this.agora();
    for (const s of this.hub.sessoes.values()) {
      if (s.status !== 'online' || !s.conta) continue;
      if (precisaLerTermos(s.termos, agora) && (!s.termosLidosEm || agora - s.termosLidosEm > 30 * 60_000)) {
        s.termosLidosEm = agora;
        await s.lerTermos({ fetch: this.buscar }).catch((e) => this.log(`${s.nick}: não consegui conferir os Termos (${e.message})`));
      }
      const versao = this.caca.jogo?.mod?.termos?.TERMOS_VERSAO ?? null;
      const chaveT = `${s.nick}|termos|${versao}`;
      if (termosPendentes(s.termos?.versao, versao) && !this.avisadosDoJogo.has(chaveT)) {
        this.avisadosDoJogo.add(chaveT);
        this.avisar({ tipo: 'termos', titulo: `${s.nick}: aceite os Termos novos no jogo`, texto: 'O PokeIdle tem Termos de Uso novos. Abra Ver o jogo e aceite; o app não aceita por você.' });
      }
    }
  }

  // ---------- hunts (troca só com o seu toque) ----------

  huntsDaConta(nick) {
    const s = this.hub.sessoes.get(nick);
    const nivel = Number(s?.conta?.level) || 0;
    const atual = s?.conta?.huntSlug ?? null;
    return (this.caca.porConta.get(nick)?.hunts ?? [])
      .map((h) => ({ slug: h.slug, nome: h.nome, nivel: h.nivel ?? 1, liberada: (h.nivel ?? 1) <= nivel, atual: h.slug === atual }))
      .sort((a, b) => a.nivel - b.nivel);
  }

  async trocarHunt(nick, slug) {
    const s = this.hub.sessoes.get(nick);
    const conta = s?.conta;
    if (!s || !conta) return { ok: false, motivo: 'a conta ainda não mandou o estado' };
    const hunt = this.caca.porConta.get(nick)?.hunts.find((h) => h.slug === slug);
    if (!hunt) return { ok: false, motivo: 'hunt que o jogo não listou' };
    if ((hunt.nivel ?? 1) > (Number(conta.level) || 0)) return { ok: false, motivo: `precisa do treinador no nível ${hunt.nivel}` };
    if (conta.huntSlug === slug) return { ok: true, motivo: 'já está nessa hunt' };
    if (conta.boss?.arena || conta.mistico || conta.safari?.dentro || conta.casa?.dentro) return { ok: false, motivo: 'a conta está numa arena, no Místico, no Safari ou em casa: saia pelo jogo antes' };
    const enviadoEm = this.agora();
    const d = this.hub.comando(nick, { t: 'hunt.select', slug });
    if (!d.ok) return { ok: false, motivo: d.motivo === 'conta não está online' ? 'a conta não está online' : d.motivo };
    // Confere no estado que o jogo trocou mesmo (ele recusa durante a trava de combate).
    for (let i = 0; i < 20; i++) {
      await this.esperar(500);
      if (s.conta?.huntSlug === slug) { this.log(`${nick}: foi para a hunt ${hunt.nome} pelo app`); this.emit('mudou', { nick }); return { ok: true }; }
      if (s.ultimoAviso && s.ultimoAviso.em >= enviadoEm) return { ok: false, motivo: `o jogo recusou: ${s.ultimoAviso.texto || 'sem motivo informado'}` };
    }
    return { ok: false, motivo: 'o jogo não trocou (pode estar no meio de uma luta); tente de novo em alguns segundos' };
  }

  async ondeCacar(nick, ordem = 'xp', aoProgresso = null) {
    const s = this.hub.sessoes.get(nick);
    if (!s?.conta) return { ok: false, erro: 'A conta ainda não mandou o estado do jogo.' };
    try {
      const r = await this.caca.consultar({
        nick, conta: s.conta, ordem: ['ouro', 'shiny', 'outland'].includes(ordem) ? ordem : 'xp',
        medidor: (slug, pk) => s.ritmoMedido(slug, pk),
        metricas: s.metricas,
        aoPasso: async (feitas, total) => { aoProgresso?.(feitas / total); await this.esperar(0); },
      });
      return { ok: !r.erro, ...r };
    } catch (erro) {
      this.log(`Onde caçar: ${erro.message}`);
      return { ok: false, erro: `Não deu para calcular: ${erro.message}` };
    }
  }

  // ---------- reabastecer (compra com ouro, nas suas regras) ----------

  reabLigadoPara(nick) {
    const c = this.reab.config;
    return !!c.ativo && (Array.isArray(c.contas) ? c.contas.includes(nick) : false);
  }

  gastoHoje(nick) {
    const g = this.reab.gasto[nick];
    return g?.dia === diaDe(this.agora()) ? g.ouro : 0;
  }

  somarGasto(nick, v) {
    this.reab.gasto[nick] = { dia: diaDe(this.agora()), ouro: Math.max(0, this.gastoHoje(nick) + v) };
  }

  estadoReab(nick) {
    const s = this.hub.sessoes.get(nick);
    const conta = s?.conta ?? {};
    const cat = this.caca.catalogos(nick);
    const horas = (s?.msOnline(this.agora()) ?? 0) / 3_600_000;
    const proj = this.reabLigadoPara(nick) && s ? projecaoDoDia({ config: this.reab.config, metricas: s.metricas, horas, catalogos: cat, gastoHoje: this.gastoHoje(nick) }) : null;
    return {
      ok: true, nick,
      ligado: this.reabLigadoPara(nick),
      ouroMaxPorDia: this.reab.config.ouroMaxPorDia,
      reservaOuro: this.reab.config.reservaOuro,
      regras: this.reab.config.regras.map((r) => ({ ...r, preco: precoDe(r, cat), estoque: estoqueDe(r, conta), pendente: this.reabPendentes.get(nick)?.has(`${r.kind}:${r.id}`) ?? false })),
      opcoes: opcoesDeCompra(conta, cat),
      ouro: Number(conta.gold) || 0,
      gastoHoje: this.gastoHoje(nick),
      historico: this.reab.historico.filter((h) => h.nick === nick).slice(0, 10),
      avisos: this.reabAvisos.get(nick) ?? [],
      projecao: proj,
      online: s?.status === 'online',
    };
  }

  // Liga/desliga para esta conta; regras e limites valem para todas.
  async salvarReabastecer(nick, { ligado, ouroMaxPorDia, reservaOuro, regras } = {}) {
    const atual = this.reab.config;
    const nova = normalizarConfig({ ...atual, ouroMaxPorDia: ouroMaxPorDia ?? atual.ouroMaxPorDia, reservaOuro: reservaOuro ?? atual.reservaOuro, regras: regras ?? atual.regras, ativo: true });
    const s = this.hub.sessoes.get(nick);
    nova.regras = validarRegras(nova.regras, opcoesDeCompra(s?.conta ?? {}, this.caca.catalogos(nick)), atual.regras);
    const contas = new Set([...this.hub.sessoes.keys()].filter((n) => this.reabLigadoPara(n)));
    if (ligado === true) contas.add(nick);
    if (ligado === false) contas.delete(nick);
    const antes = this.reabLigadoPara(nick);
    this.reab.config = { ...nova, contas: [...contas], ativo: contas.size > 0 };
    this.reabFalhas.clear();
    await this.salvarReab();
    if (ligado !== undefined && antes !== !!ligado) this.log(`Reabastecer ${ligado ? 'ligado' : 'desligado'} para ${nick}`);
    else this.log('Reabastecer: regras salvas');
    return this.estadoReab(nick);
  }

  rodadaReabastecer() {
    const agora = this.agora();
    let mudou = false;
    for (const [nick, s] of this.hub.sessoes) {
      const pend = this.reabPendentes.get(nick) ?? new Map();
      this.reabPendentes.set(nick, pend);
      const conta = s.conta;
      // Confere as compras feitas: o estoque subiu? Se não subiu em 90 s (online), a compra não valeu.
      for (const [chave, p] of pend) {
        if (s.status !== 'online') p.em += agora - (p.vistoEm ?? agora);
        p.vistoEm = agora;
        if (s.status !== 'online') continue;
        if (estoqueDe(p.regra, conta) > p.estoqueAntes) {
          pend.delete(chave);
          this.reabFalhas.set(`${nick}|${chave}`, 0);
          p.registro.confirmado = true;
          this.log(`Reabastecer: ${p.qtd} ${p.regra.nome} confirmadas no estoque de ${nick}`);
          mudou = true;
        } else if (agora - p.em > ESPERA_CONFIRMACAO_MS) {
          pend.delete(chave);
          p.registro.confirmado = false;
          this.somarGasto(nick, -p.custo);
          const n = (this.reabFalhas.get(`${nick}|${chave}`) ?? 0) + 1;
          this.reabFalhas.set(`${nick}|${chave}`, n);
          this.log(`Reabastecer: a compra de ${p.regra.nome} não apareceu no estoque de ${nick} (${n}ª vez)`);
          if (n >= FALHAS_PARA_DESLIGAR) {
            const regra = this.reab.config.regras.find((r) => `${r.kind}:${r.id}` === chave);
            if (regra) regra.ligado = false;
            this.log(`Reabastecer: desliguei a compra de ${p.regra.nome} depois de ${n} falhas seguidas`);
            this.avisar({ tipo: 'reabastecer', titulo: `Reabastecer desligou ${p.regra.nome}`, texto: `A compra não apareceu no estoque ${n} vezes seguidas. Confira em Ajustes > Reabastecer.` });
          }
          mudou = true;
        }
      }
      if (!this.reabLigadoPara(nick) || s.status !== 'online' || this.hub.guardiao.parado) continue;
      const { compras, avisos } = planejar({ config: { ...this.reab.config, ativo: true }, conta, catalogos: this.caca.catalogos(nick), gastoHoje: this.gastoHoje(nick), pendentes: pend });
      this.reabAvisos.set(nick, avisos);
      for (const c of compras) {
        const d = this.hub.comando(nick, c.msg);
        if (!d.ok) { this.log(`Reabastecer: o Guardião segurou a compra de ${c.regra.nome} (${d.motivo})`); continue; }
        const registro = { em: agora, nick, nome: c.regra.nome, qtd: c.qtd, custo: c.custo, estoqueAntes: c.estoqueAntes, confirmado: null };
        this.reab.historico.unshift(registro);
        this.reab.historico.length = Math.min(this.reab.historico.length, 50);
        pend.set(c.chave, { ...c, em: agora, registro });
        this.somarGasto(nick, c.custo);
        this.log(`Reabastecer: ${nick} comprando ${c.qtd} ${c.regra.nome} por ${c.custo.toLocaleString('pt-BR')} de ouro (estoque em ${c.estoqueAntes.toLocaleString('pt-BR')})`);
        mudou = true;
      }
    }
    if (mudou) return this.salvarReab();
    return null;
  }

  // ---------- volta à hunt depois do nocaute (a única troca de hunt sem o seu toque, como no hub) ----------

  rodadaVoltaHunt() {
    for (const [nick, s] of this.hub.sessoes) {
      this.volta.anotarEstado(nick, s.conta);
      const r = this.volta.passo(nick, s.conta, { agora: this.agora(), ligado: this.prefs.voltaHunt?.ligado !== false, podeAgir: s.status === 'online' });
      if (!r) continue;
      if (r.enviar) {
        const d = this.hub.comando(nick, r.enviar);
        this.log(d.ok ? `${nick}: ${r.log}` : `${nick}: não deu para ${r.log} (${d.motivo})`);
      } else if (r.voltou) {
        this.log(`${nick}: de volta à hunt ${r.voltou} depois do nocaute`);
      } else if (r.parou) {
        this.log(`${nick}: parei de voltar à hunt sozinho (${r.parou})`);
        this.avisar({ tipo: 'desmaio', titulo: `${nick}: ficou no Centro Pokémon`, texto: `Parei de curar e voltar à hunt sozinho: ${r.parou}. Cada desmaio custa XP do treinador: veja poções, revives ou uma hunt mais leve.` });
      }
    }
  }

  // ---------- avisos ----------

  avisar(aviso, { forcar = false } = {}) {
    // A Atividade guarda todo aviso de um tipo ligado, mesmo com o aviso no celular desligado.
    if (forcar || this.prefs.avisos.tipos[aviso.tipo] !== false) this.extras.anotar(aviso);
    if (!forcar && (!this.prefs.avisos.ligado || this.prefs.avisos.tipos[aviso.tipo] === false)) return null;
    this.log(`Aviso: ${aviso.titulo}${aviso.texto ? ` — ${aviso.texto}` : ''}`);
    this.emit('aviso', aviso);
    return aviso;
  }

  condicoes() {
    const agora = this.agora();
    const contas = [];
    const extras = {};
    for (const s of this.hub.sessoes.values()) {
      const cacando = s.status === 'online' && !!s.conta?.huntSlug && !s.conta?.noCentro;
      this.semAbates.set(s.nick, this.parados.ver(s.nick, { cacando, abates: s.metricas?.abates, agora }));
      contas.push({ nick: s.nick, status: s.status, motivo: s.motivo, semAbatesMin: this.semAbates.get(s.nick) ?? 0, captcha: s.captcha ?? null, teto: tetoDaConta(s.conta), celular: true });
      const cat = this.caca.catalogos(s.nick);
      const horas = s.msOnline(agora) / 3_600_000;
      let estoque = null;
      try {
        const inv = inventario(s.conta, cat, s.metricas, horas, agora);
        const auto = (kind, id) => this.reabLigadoPara(s.nick) && this.reab.config.regras.some((r) => r.ligado && r.kind === kind && r.id === id);
        estoque = {
          ...inv.resumo,
          bolaPrincipal: inv.bolas[0] ? { id: inv.bolas[0].id, nome: inv.bolas[0].nome, qtd: inv.bolas[0].qtd } : null,
          autoPocao: inv.pocoes.some((p) => auto('item', p.id)),
          autoBola: inv.bolas[0] ? auto('ball', inv.bolas[0].id) : false,
          reviveNoJogo: !!s.conta?.automation?.autoRevive,
          reabRevive: inv.revives.some((p) => auto('item', p.id)),
        };
      } catch { estoque = null; }
      const proj = this.reabLigadoPara(s.nick) ? projecaoDoDia({ config: this.reab.config, metricas: s.metricas, horas, catalogos: cat, gastoHoje: this.gastoHoje(s.nick) }) : null;
      extras[s.nick] = { estoque: s.conta ? estoque : null, projecaoReab: proj ? { ...proj, dia: diaDe(agora) } : null, relogios: s.conta ? this.relogios(s, agora) : [] };
    }
    // Lives paradas (2.1): aberta há 15 min sem ganhar ponto.
    const lives = this.lives.resumo();
    const paradas = lives.ligado ? lives.lugares.map((l, i) => ({
      chave: `live-parada:${i}`, tipo: 'lives', ativo: !!l.tocando && l.parada, esperarMs: 0,
      titulo: `Live parada: ${l.plataforma === 'twitch' ? 'Twitch' : 'Kick'} ${l.tocando ?? ''}`,
      texto: `Há ${l.paradaMin} min sem ganhar ponto. Confira se você entrou na ${l.plataforma === 'twitch' ? 'Twitch' : 'Kick'} em Lives; o app recarrega a live na próxima troca.`,
      volta: { titulo: `Live voltou a contar: ${l.tocando ?? ''}`, texto: 'Os pontos voltaram a entrar.' },
    })) : [];
    return condicoesDoHub({ contas, extras, agora }).concat(paradas);
  }

  async rodadaAvisos() {
    const antes = JSON.stringify(this.vigia.avisados);
    for (const a of this.vigia.verificar(this.condicoes(), this.agora())) this.avisar(a);
    if (JSON.stringify(this.vigia.avisados) !== antes) {
      try { await this.armazem.gravar(CHAVES.avisados, JSON.stringify(this.vigia.avisados)); } catch { /* sem armazém */ }
    }
  }

  // A plataforma informa se há VPN/proxy; avisa na hora em que aparece e depois a cada hora.
  informarVpn(r) {
    const agora = this.agora();
    const ativa = !!r?.vpn;
    if (ativa && (!this.vpn.ativa || agora - this.vpn.avisadaEm > 60 * 60_000)) {
      this.vpn.avisadaEm = agora;
      this.avisar({ tipo: 'vpn', ...textoDoAvisoVpn(r) });
    }
    this.vpn.ativa = ativa;
  }

  // ---------- backup (preferências; a sessão das contas NUNCA entra) ----------

  exportar() {
    return JSON.stringify({
      formato: 'pokehubidle-backup', versao: 1, em: new Date(this.agora()).toISOString(),
      reabastecer: { config: this.reab.config },
      avisos: this.prefs.avisos,
      voltaHunt: this.prefs.voltaHunt,
      dropsDesligados: this.prefs.dropsDesligados,
      cartao: this.prefs.cartao,
    }, null, 1);
  }

  /** Aceita o backup do app ou os arquivos do hub do PC (dados/reabastecer.json e dados/preferencias.json). */
  async importar(texto) {
    let j;
    try { j = JSON.parse(texto); } catch { return { ok: false, motivo: 'o arquivo não é um JSON válido' }; }
    if (!j || typeof j !== 'object') return { ok: false, motivo: 'arquivo vazio' };
    if (/token|sessao|senha/i.test(Object.keys(j).join(','))) return { ok: false, motivo: 'o arquivo tem campos de sessão; o app não importa isso' };
    const feitos = [];
    const configReab = j.formato === 'pokehubidle-backup' ? j.reabastecer?.config : (j.config && Array.isArray(j.config.regras) ? j.config : null);
    if (configReab) {
      this.reab.config = { ...normalizarConfig(configReab), contas: Array.isArray(configReab.contas) ? configReab.contas.map(String).slice(0, 4) : [], ativo: !!configReab.ativo };
      if (!this.reab.config.contas.length) this.reab.config.ativo = false;
      await this.salvarReab();
      feitos.push(`reabastecer (${this.reab.config.regras.length} regra${this.reab.config.regras.length === 1 ? '' : 's'}, ${this.reab.config.contas.length} conta${this.reab.config.contas.length === 1 ? '' : 's'})`);
    }
    if (j.avisos || j.voltaHunt) {
      this.prefs = normalizarPrefs({
        ...this.prefs,
        ...(j.avisos ? { avisos: j.avisos } : {}), ...(j.voltaHunt ? { voltaHunt: j.voltaHunt } : {}),
      });
      await this.salvarPrefs();
      if (j.avisos) feitos.push('avisos');
      if (j.voltaHunt) feitos.push('volta à hunt');
    }
    if (!feitos.length) return { ok: false, motivo: 'não achei reabastecer nem avisos nesse arquivo' };
    this.log(`Backup importado: ${feitos.join(', ')}`);
    return { ok: true, feitos };
  }
}
