// O "miolo" do app: o que o hub do PC faz no processo principal (app/principal.js), sem Electron.
// Liga as contas, guarda as preferências no armazém da plataforma e roda as rodadas de
// reabastecer, volta à hunt depois do nocaute e avisos. As telas só leem daqui e pedem ações.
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
import { inventario } from '../conta-extras.js';
import { textoDoAvisoVpn } from '../vpn.js';
import { Galeria, TIPOS as TIPOS_GALERIA } from '../galeria.js';
import { ChocadeiraAuto } from '../chocadeira-auto.js';
import { PasseAuto, avisoDoResgate, condicoesDoPremium, situacaoDoPasse, textoDoPremio } from '../passe-auto.js';
import { relogiosDaConta } from '../relogios.js';
import { lembretesDoDia } from '../lembretes.js';
import { avisoDaGuerra, precisaLerTermos, precisaPedirGuerra, precisaPedirTorre, relogioDaTorre, termosPendentes } from '../torre-guerra.js';
import { condicoesDoVoto, lerVoto, precisaConsultarVoto, situacaoDoVoto } from '../voto.js';
import { condicoesDoInicial, situacaoDoInicial } from '../inicial.js';
import { avisoDeMensagem } from '../avisos-eventos.js';
import { MercadoDoApp } from './mercado.js';
import { LivesDoApp } from './lives.js';
import { ExtrasDoApp } from './extras.js';
import { Telinhas } from './telinha.js';
import { MaisDoApp } from './mais.js';
import { PrecosDePokemon } from './precos-pk.js';
import { IconesDoApp } from './icones-app.js';
import { VendaNpcAuto } from '../venda-npc.js';
import { infoVip } from '../automacoes.js';

export { TIPOS_GALERIA };

export const CHAVES = Object.freeze({
  reab: 'prefs/reabastecer.json',
  prefs: 'prefs/app.json',
  avisados: 'prefs/avisados.json',
  galeria: 'dados/galeria.json',
});

// O que roda no celular (modo enxuto): o farm das contas, as lives, o reabastecer e o essencial para avisos e Termos.
export const RODADAS_DO_ENXUTO = new Set(['Reabastecer', 'Volta à hunt', 'Avisos', 'Lives', 'Atividade', 'Leituras do jogo']);

// Tipos de aviso que fazem sentido no app agora (os de lives, mercado e afins chegam depois).
export const TIPOS_DO_APP = ['conta', 'vpn', 'estoque', 'reabastecer', 'shiny', 'drop', 'desmaio', 'chocadeira', 'evento', 'prey', 'passe', 'termos', 'mensagem', 'voto', 'inicial', 'mercado', 'compra', 'venda', 'melhorHunt', 'objetivos'];
// Rodadas que mandam comando para o jogo: com Parar tudo ligado, nem tentam.
const RODADAS_COM_ACAO = new Set(['Reabastecer', 'Volta à hunt', 'Chocadeira', 'Passe', 'Hunt melhor']);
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
  constructor({ armazem, buscar, config, relogio = {}, plataformaLives = null, principal = null, enxuto = false }) {
    super();
    // Enxuto (o APK no celular): só o farm das contas, as lives, o reabastecer e o Onde caçar. As rodadas de
    // mercado, galeria, histórico, venda ao NPC, Passe, chocadeira e hunt melhor não rodam (o PC mantém tudo).
    this.enxuto = !!enxuto;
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
    this.galeria = new Galeria([], { agora: this.agora });
    this.galeriaMudou = false;
    this.chocadeira = new ChocadeiraAuto();
    this.passeAuto = new PasseAuto();
    this.votos = {};
    this.votoConsultadoEm = {};
    this.avisadosDoJogo = new Set();
    this.timers = [];
    this.ligarEventos();
    this.mercado = new MercadoDoApp(this);
    this.lives = new LivesDoApp(this, { plataforma: plataformaLives });
    this.extras = new ExtrasDoApp(this);
    this.telinhas = new Telinhas();
    this.mais = new MaisDoApp(this);
    this.mais.ligarEventos();
    this.pk = new PrecosDePokemon(this);
    this.pk.ligarEventos();
    this.icones = new IconesDoApp(this);
    this.vendaNpc = new VendaNpcAuto();
  }

  log(texto) { this.emit('log', texto); }

  ligarEventos() {
    const h = this.hub;
    h.on('log', (t) => this.log(t));
    h.on('status', (e) => this.emit('status', e));
    h.on('token', (e) => this.emit('token', e));
    h.on('welcome', ({ nick, mensagem }) => {
      this.caca.guardarWelcome(nick, mensagem);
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
      try {
        const slug = this.hub.sessoes.get(nick)?.conta?.huntSlug ?? null;
        const nome = slug ? this.caca.porConta.get(nick)?.hunts.find((x) => x.slug === slug)?.nome ?? null : null;
        if (this.galeria.aoEvento(nick, evento, { hunt: slug ? { slug, nome } : null, nomeDoItem: (id) => this.nomeDoItem(nick, id) }).length) {
          this.galeriaMudou = true;
          this.emit('galeria', { nick });
        }
      } catch (e) { this.log(`Galeria: ${e.message}`); }
    });
    h.on('passe', ({ nick, resgate }) => {
      this.passeAuto.confirmar(nick);
      const aviso = avisoDoResgate(nick, resgate, this.nomesDoPasse(nick));
      if (!aviso) return;
      this.log(`${nick}: ${aviso.titulo.replace(`${nick}: `, '')}: ${aviso.texto}`);
      this.avisar(aviso);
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
    this.vigia = new Vigia({ avisados: await lerJson(this.armazem, CHAVES.avisados, {}) });
    this.galeria = new Galeria(await lerJson(this.armazem, CHAVES.galeria, []), { agora: this.agora });
    await this.mercado.carregar();
    await this.lives.carregar();
    await this.extras.carregar();
    await this.mais.carregar();
    await this.pk.carregar();
  }

  async salvarReab() {
    try { await this.armazem.gravar(CHAVES.reab, JSON.stringify(this.reab)); } catch (e) { this.log(`Reabastecer: não gravou (${e.message})`); }
  }

  async salvarPrefs() {
    try { await this.armazem.gravar(CHAVES.prefs, JSON.stringify(this.prefs)); } catch (e) { this.log(`Preferências: não gravou (${e.message})`); }
  }

  async mudarPrefs({ avisosLigado, tipo, tipoLigado, voltaHunt, chocadeira, passe, vendaNpc } = {}) {
    const p = structuredClone(this.prefs);
    if (vendaNpc !== undefined) p.vendaNpc = { ...p.vendaNpc, ...vendaNpc };
    if (chocadeira !== undefined) p.chocadeira = { ligado: !!chocadeira };
    if (passe !== undefined) p.passe = { ligado: !!passe };
    if (avisosLigado !== undefined) p.avisos.ligado = !!avisosLigado;
    if (tipo && Object.hasOwn(p.avisos.tipos, tipo)) p.avisos.tipos[tipo] = !!tipoLigado;
    if (voltaHunt !== undefined) p.voltaHunt = { ligado: !!voltaHunt };
    this.prefs = normalizarPrefs(p);
    await this.salvarPrefs();
    return this.prefs;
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
      this.setInterval(() => this.rodada('Chocadeira', () => this.rodadaChocadeira()), 5_000),
      this.setInterval(() => this.rodada('Venda ao NPC', () => this.rodadaVendaNpc()), 3_000),
      this.setInterval(() => this.rodada('Passe', () => this.rodadaPasse()), 10_000),
      this.setInterval(() => this.rodada('Leituras do jogo', () => this.rodadaLeiturasDoJogo()), 60_000),
      this.setInterval(() => this.rodada('Galeria', () => this.salvarGaleria()), 60_000),
      this.setInterval(() => this.rodada('Mercado', () => this.mercado.rodada()), 60_000),
      this.setInterval(() => this.rodada('Lives', async () => { await this.lives.rodada(); await this.lives.salvarPontos(); }), 60_000),
      this.setInterval(() => this.rodada('Hunt melhor', () => this.extras.rodadaHuntMelhor()), 5 * 60_000),
      this.setInterval(() => this.rodada('Atividade', () => this.extras.salvar()), 30_000),
      this.setInterval(() => this.rodada('Histórico', () => { this.mais.rodadaHistorico(); return Promise.all([this.mais.salvar(), this.pk.salvar()]); }), 60_000),
      this.setInterval(() => this.rodada('Preços de pokémon', () => this.pk.rodada()), 2_000),
    );
  }

  rodada(nome, f) {
    if (this.parado && RODADAS_COM_ACAO.has(nome)) return;
    if (this.enxuto && !RODADAS_DO_ENXUTO.has(nome)) return;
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
    this.mais.rodadaHistorico();
    this.mais.salvar();
    this.pk.salvar();
    this.lives?.salvarPontos?.();
    this.salvarGaleria();
    this.mercado.salvarPendentes();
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
        huntMelhor: this.extras.huntMelhor.get(s.nick) ?? null,
        vip: s.conta ? infoVip(s.conta, agora) : null,
        estoqueBruto: est ? { pocoes: est.pocoes, bolas: est.bolas } : null,
        telinha: this.telinhas.de(s.nick),
        capturas: { total: Number(s.metricas?.capturas) || 0, shinies: Number(s.metricas?.shinies) || 0, porH: horas >= 0.05 ? (Number(s.metricas?.capturas) || 0) / horas : null },
        ritmoConta: this.enxuto ? null : this.extras.ritmoDaConta(s.nick),
        avisosNovos: novos[s.nick] ?? 0,
      };
    });
  }

  // ---------- relógios, passe, torre, guerra, voto, galeria (leituras; nada é gasto) ----------

  relogios(s, agora = this.agora()) {
    try {
      return relogiosDaConta(s.conta, { ovos: this.caca.jogo?.mod?.chocadeira?.OVO_POR_ID, modTorre: this.caca.jogo?.mod?.torre, torre: s.torre, guerra: s.conta?.guild?.id != null ? s.guerra : null }, agora)
        .filter((r) => (r.ate || r.pronto || r.livre) && r.grupo !== 'Lives' && r.nome !== 'VIP')
        .sort((a, b) => (b.pronto - a.pronto) || (!!b.livre - !!a.livre) || ((a.ate ?? Infinity) - (b.ate ?? Infinity)));
    } catch { return []; }
  }

  nomesDoPasse(nick) {
    return {
      nomeDoItem: (id) => this.nomeDoItem(nick, id),
      nomeDaBola: (id) => this.caca.catalogos(nick)?.catalogoBolas?.find((b) => b.id === Number(id))?.nome ?? null,
    };
  }

  // Tudo o que a aba Jogo mostra de cada conta.
  quadroDoJogo() {
    const agora = this.agora();
    return [...this.hub.sessoes.values()].map((s) => {
      const c = s.conta;
      let passe = null;
      try {
        const sit = situacaoDoPasse(c, this.caca.jogo?.mod?.passe, agora);
        const nomes = this.nomesDoPasse(s.nick);
        passe = { ...sit, hoje: sit.hoje ? { ...sit.hoje, free: sit.hoje.free.map((p) => textoDoPremio(p, nomes)), vip: sit.hoje.vip.map((p) => textoDoPremio(p, nomes)) } : null };
      } catch { passe = null; }
      return {
        nick: s.nick,
        online: s.status === 'online',
        temEstado: !!c,
        passe,
        torre: relogioDaTorre(s.torre, agora),
        guerra: s.guerra ?? null,
        temGuild: c?.guild?.id != null,
        guild: c?.guild?.nome ?? c?.guild?.name ?? null,
        termosPendentes: termosPendentes(s.termos?.versao, this.caca.jogo?.mod?.termos?.TERMOS_VERSAO ?? null),
        voto: situacaoDoVoto(this.votos[s.nick], agora),
        relogios: this.relogios(s, agora),
      };
    });
  }

  listaDaGaleria(filtro = {}) { return this.galeria.lista(filtro); }

  async salvarGaleria() {
    if (!this.galeriaMudou) return;
    this.galeriaMudou = false;
    try { await this.armazem.gravar(CHAVES.galeria, JSON.stringify(this.galeria.paraSalvar())); } catch (e) { this.log(`Galeria: não gravou (${e.message})`); }
  }

  rodadaChocadeira() {
    for (const [nick, s] of this.hub.sessoes) {
      const r = this.chocadeira.passo(nick, s.conta, { ligado: this.prefs.chocadeira?.ligado !== false, podeAgir: s.status === 'online', agora: this.agora() });
      if (!r) continue;
      if (r.enviar) {
        const d = this.hub.comando(nick, r.enviar);
        if (!d.ok) this.chocadeira.estado(nick).pendente = null;
        this.log(d.ok ? `${nick}: ${r.log}` : `${nick}: não deu para ${r.log} (${d.motivo})`);
      } else if (r.parou) this.log(`${nick}: chocadeira automática parada (${r.parou})`);
    }
  }

  // Venda ao NPC dos pokémon parados no Depot (desligada por padrão; as mesmas proteções do hub: nunca a equipe,
  // o ativo, o inicial, a Coleção, quem segura item nem os especiais que o jogo pede confirmação).
  notaDoPokemon(pk) {
    if (Number.isFinite(Number(pk?.nota)) && pk.nota !== null) return Number(pk.nota);
    const mod = this.caca.jogo?.mod;
    const esp = this.caca.jogo?.especies?.get?.(Number(pk?.speciesId));
    if (!mod?.nota?.notaDePokemon || !esp) return null;
    try { const n = mod.nota.notaDePokemon(pk, esp); return Number.isFinite(n) ? n : null; } catch { return null; }
  }

  rodadaVendaNpc() {
    if (this.prefs.vendaNpc?.ligado !== true) return;
    for (const [nick, s] of this.hub.sessoes) {
      const r = this.vendaNpc.passo(nick, s.conta, {
        ligado: true, podeAgir: s.status === 'online', nota: (pk) => this.notaDoPokemon(pk), notaLimite: this.prefs.vendaNpc.notaLimite, mod: this.caca.jogo?.mod, agora: this.agora(),
      });
      if (!r) continue;
      if (r.enviar) {
        const d = this.hub.comando(nick, r.enviar);
        if (!d.ok) this.vendaNpc.estado(nick).pendente = null;
        this.log(d.ok ? `${nick}: ${r.log}` : `${nick}: não deu para ${r.log} (${d.motivo})`);
      } else if (r.parou) this.log(`${nick}: venda ao NPC parada (${r.parou})`);
    }
  }

  // Resgate grátis do prêmio do dia: só se você ligar (o Premium nunca é comprado).
  rodadaPasse() {
    for (const [nick, s] of this.hub.sessoes) {
      const r = this.passeAuto.passo(nick, s.conta, { ligado: this.prefs.passe?.ligado === true, podeAgir: s.status === 'online', mod: this.caca.jogo?.mod?.passe, agora: this.agora() });
      if (!r) continue;
      if (r.enviar) {
        const d = this.hub.comando(nick, r.enviar);
        if (!d.ok) this.passeAuto.estado(nick).enviadoEm = 0;
        this.log(d.ok ? `${nick}: ${r.log}` : `${nick}: não deu para ${r.log} (${d.motivo})`);
      } else if (r.parou) this.log(`${nick}: resgate do Passe parado (${r.parou})`);
    }
  }

  // Torre a cada 10 min, Guerra a cada 30 min (com guild), Termos a cada 6 h, voto a cada 30 min. Só leitura.
  async rodadaLeiturasDoJogo() {
    if (this.hub.guardiao.parado) return;
    const agora = this.agora();
    for (const s of this.hub.sessoes.values()) {
      if (s.status !== 'online' || !s.conta) continue;
      if (!this.enxuto && precisaPedirTorre(s.torre, agora) && (!s.torrePedidaEm || agora - s.torrePedidaEm > 5 * 60_000)) {
        s.torrePedidaEm = agora;
        this.hub.comando(s.nick, { t: 'torre.info' });
      } else if (!this.enxuto && s.conta.guild?.id != null && precisaPedirGuerra(s.guerra, agora) && (!s.guerraPedidaEm || agora - s.guerraPedidaEm > 15 * 60_000)) {
        s.guerraPedidaEm = agora;
        this.hub.comando(s.nick, { t: 'guild.pvp.info', forca: 1 });
      } else if (precisaLerTermos(s.termos, agora) && (!s.termosLidosEm || agora - s.termosLidosEm > 30 * 60_000)) {
        s.termosLidosEm = agora;
        await s.lerTermos({ fetch: this.buscar }).catch((e) => this.log(`${s.nick}: não consegui conferir os Termos (${e.message})`));
      }
      if (!this.enxuto && precisaConsultarVoto(this.votos[s.nick], agora) && agora - (this.votoConsultadoEm[s.nick] ?? 0) >= 5 * 60_000) {
        this.votoConsultadoEm[s.nick] = agora;
        try {
          const d = await s.lerVoto({ fetch: this.buscar });
          if (d && !d.erro) this.votos[s.nick] = lerVoto(d, agora);
        } catch (e) { this.log(`${s.nick}: não consegui ler o voto do IdleHub (${e.message})`); }
      }
      const versao = this.caca.jogo?.mod?.termos?.TERMOS_VERSAO ?? null;
      const chaveT = `${s.nick}|termos|${versao}`;
      if (termosPendentes(s.termos?.versao, versao) && !this.avisadosDoJogo.has(chaveT)) {
        this.avisadosDoJogo.add(chaveT);
        this.avisar({ tipo: 'termos', titulo: `${s.nick}: aceite os Termos novos no jogo`, texto: 'O PokeIdle tem Termos de Uso novos. Abra Ver o jogo e aceite; o app não aceita por você.' });
      }
      const guerra = avisoDaGuerra(s.guerra);
      const chaveG = `${s.nick}|guerra|${s.guerra?.ultima?.dia ?? ''}|${s.guerra?.posicao ?? ''}`;
      if (guerra && !this.avisadosDoJogo.has(chaveG)) {
        this.avisadosDoJogo.add(chaveG);
        this.avisar({ tipo: 'termos', titulo: `${s.nick}: Guerra de Guilds`, texto: guerra });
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
      if (s.conta?.huntSlug === slug) { this.log(`${nick}: foi para a hunt ${hunt.nome} pelo app`); this.extras.esquecerHuntMelhor(nick); this.emit('mudou', { nick }); return { ok: true }; }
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
      contas.push({ nick: s.nick, status: s.status, motivo: s.motivo, semAbatesMin: this.semAbates.get(s.nick) ?? 0 });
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
    const sessoes = [...this.hub.sessoes.values()];
    const mod = this.caca.jogo?.mod;
    return condicoesDoHub({ contas, extras, agora, ...this.mercado.condicoes() })
      .concat(this.pk.condicoes())
      .concat(lembretesDoDia({
        contas: sessoes.filter((x) => x.status === 'online').map((x) => ({ nick: x.nick, nivel: x.conta?.level, tipoDoDia: x.conta?.diaSazonal?.tipo, passeUltimo: x.conta?.passe?.ultimo, passeDegrau: x.conta?.passe?.degrau })),
        agora,
      }))
      .concat(condicoesDoPremium(sessoes.map((x) => ({ nick: x.nick, premiumAte: situacaoDoPasse(x.conta, mod?.passe, agora).premiumAte })), agora))
      .concat(condicoesDoInicial(sessoes.filter((x) => x.conta).map((x) => ({ nick: x.nick, inicial: situacaoDoInicial(x.conta, mod?.inicial) }))))
      .concat(condicoesDoVoto(this.votos, agora))
      .concat(this.mais.condicoes());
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
      chocadeira: this.prefs.chocadeira,
      passe: this.prefs.passe,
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
    if (j.avisos || j.voltaHunt || j.chocadeira || j.passe) {
      this.prefs = normalizarPrefs({
        ...this.prefs,
        ...(j.avisos ? { avisos: j.avisos } : {}), ...(j.voltaHunt ? { voltaHunt: j.voltaHunt } : {}),
        ...(j.chocadeira ? { chocadeira: j.chocadeira } : {}), ...(j.passe ? { passe: j.passe } : {}),
      });
      await this.salvarPrefs();
      if (j.avisos) feitos.push('avisos');
      if (j.voltaHunt) feitos.push('volta à hunt');
      if (j.chocadeira) feitos.push('chocadeira');
      if (j.passe) feitos.push('passe');
    }
    if (!feitos.length) return { ok: false, motivo: 'não achei reabastecer nem avisos nesse arquivo' };
    this.log(`Backup importado: ${feitos.join(', ')}`);
    return { ok: true, feitos };
  }
}
