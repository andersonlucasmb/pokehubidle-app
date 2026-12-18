// Uma conexão por conta, do mesmo jeito que a tela do jogo: hello, ping a cada 25 s,
// vigia de 10 s, renovação de token, reconexão com espera crescente.
// Nada é desenhado; só contamos o que o servidor manda.

import { infoVip } from './automacoes.js';
import { Emissor } from './emissor.js';
import * as P from './protocolo.js';
import { contarEvento, criarMescla, metricasNovas, ritmo } from './metricas.js';
import { CAMPOS_CONHECIDOS, ROTULO_CAMPOS, camposNovos, ehTorre, limparTorre, resumoDaGuerra } from './torre-guerra.js';
import { tetoDaConta } from './teto.js';
import { limparOnlineUnicos } from './online.js';

// Situações em que o hub NÃO reconecta sozinho.
const SEM_RECONEXAO = new Set([
  'pausada', 'aberta-em-outro-lugar', 'bloqueada', 'rede-banida', 'rede-cheia',
  'sessao-invalida', 'banida', 'excluida', 'parada', 'sem-nick',
]);

const ROTULOS = {
  parada: 'parada',
  conectando: 'conectando',
  reconectando: 'reconectando',
  online: 'online',
  pausada: 'pausada por você',
  'aberta-em-outro-lugar': 'pausada: aberta em outro lugar',
  bloqueada: 'BLOQUEIO do servidor (4003)',
  'rede-banida': 'rede bloqueada pelo jogo',
  'rede-cheia': 'limite de contas online na rede',
  'sessao-invalida': 'sessão vencida: refaça a captura',
  banida: 'conta banida',
  excluida: 'conta excluída no jogo',
  'sem-nick': 'conta sem personagem',
};

// O que o jogo diz sobre o bônus de live (estado.twitch / estado.kick): vínculo,
// streamers oficiais ao vivo e até quando cada bônus vale (xp, captura, shiny).
function resumoLive(x, chaveCanal) {
  if (!x) return null;
  const oficiais = (Array.isArray(x.oficiais) ? x.oficiais : [])
    .filter((o) => o?.aoVivo && o?.ativo)
    .map((o) => ({ canal: o[chaveCanal], nome: o.nome ?? o[chaveCanal] }));
  return {
    vinculado: x.vinculado ?? !!x.login,
    conta: x.login ?? null,
    aoVivo: oficiais,
    bonusAte: { xp: Number(x.bonus?.xp) || 0, captura: Number(x.bonus?.captura) || 0, shiny: Number(x.bonus?.shiny) || 0 },
    pct: Number(x.pct) || null,
  };
}

// Fração do nível atual (0 a 1) pelo XP; null se o jogo não mandou os três números.
function fracaoDoNivel(xp, ini, fim) {
  const [x, a, b] = [xp, ini, fim].map(Number);
  if (![x, a, b].every(Number.isFinite) || b <= a) return null;
  return Math.min(1, Math.max(0, (x - a) / (b - a)));
}
// O pokémon que está caçando, só o que o cabeçalho mostra.
function ativoDoResumo(c) {
  const pk = (Array.isArray(c.pokemons) ? c.pokemons : []).find((p) => p.id === c.activeId);
  if (!pk) return null;
  return {
    nome: pk.nome ?? null,
    nivel: Number.isFinite(Number(pk.level)) ? Number(pk.level) : null,
    pct: fracaoDoNivel(pk.xp, pk.xpNivel, pk.xpProximo),
    looktypes: [pk.shiny ? pk.lookShiny : null, pk.looktype].map(Number).filter((x) => x > 1),
    shiny: !!pk.shiny,
    inicial: !!pk.starter,
  };
}

// Como abrir a conexão com o jogo depende da plataforma: no Node é o pacote ws, no Android é o
// WebSocket nativo (a WebView não deixa mandar o cabeçalho Origin do jogo). A casca da plataforma
// registra o seu com definirSocketPadrao; o objeto devolvido segue a interface do ws
// (on('open'|'message'|'close'|'error'), send, close, readyState).
let socketPadrao = null;
export function definirSocketPadrao(fn) { socketPadrao = fn; }

// Pokémon em campo (1.2): a equipe na ordem dos slots, com quem está desmaiado (vida zerada) marcado.
function equipeDoResumo(c) {
  const lista = (Array.isArray(c.pokemons) ? c.pokemons : []).filter((p) => p.slot != null).sort((a, b) => Number(a.slot) - Number(b.slot)).slice(0, 6);
  return lista.map((pk) => ({
    nome: pk.nome ?? null,
    nivel: Number.isFinite(Number(pk.level)) ? Number(pk.level) : null,
    looktypes: [pk.shiny ? pk.lookShiny : null, pk.looktype].map(Number).filter((x) => x > 1),
    desmaiado: pk.hp != null && Number(pk.hp) <= 0,
    ativo: pk.id === c.activeId,
  }));
}

export class Sessao extends Emissor {
  constructor({
    nick, token, dispositivo,
    url = P.URL_PADRAO, origem = P.ORIGEM, userAgent,
    criarSocket, aleatorio = Math.random, agora = () => Date.now(),
    tempos = {},
  }) {
    super();
    this.nick = nick;
    this.token = token;
    this.dispositivo = dispositivo;
    this.url = url;
    this.origem = origem;
    this.userAgent = userAgent;
    this.agora = agora;
    this.aleatorio = aleatorio;
    this.criarSocket = criarSocket ?? ((u) => {
      if (!socketPadrao) throw new Error('nenhuma conexão registrada para esta plataforma (definirSocketPadrao)');
      return socketPadrao(u, { origem, userAgent });
    });
    this.t = {
      ping: tempos.ping ?? P.PING_MS,
      vigia: tempos.vigia ?? P.VIGIA_MS,
      semWelcomeVivo: tempos.semWelcomeVivo ?? P.LIMITE_SEM_WELCOME_VIVO_MS,
      semWelcome: tempos.semWelcome ?? P.LIMITE_SEM_WELCOME_MS,
      semJogo: tempos.semJogo ?? P.LIMITE_SEM_JOGO_MS,
      escalaEspera: tempos.escalaEspera ?? 1,
    };
    this.status = 'parada';
    this.motivo = '';
    this.ws = null;
    this.tentativas = 0;
    this.timers = {};
    this.mesclar = criarMescla();
    this.conta = null; // estado mesclado da conta
    this.metricas = metricasNovas(this.agora());
    this.ultimaMsgEm = 0;
    this.ultimaMsgJogo = 0;
    this.loginVivoEm = 0;
    this.welcomeNestaConexao = false;
    this.vivoNestaConexao = false;
    this.conexoes = 0;
    this.quedas = 0;
    this.capturas = []; // as últimas capturas vistas por esta conexão (mais nova primeiro)
    // Ritmo real por hunt e pokémon: conta o tempo entre abates seguidos (intervalos de até 60 s),
    // então pausa, morte longa e tela do jogo aberta não entram.
    this.porHunt = new Map(); // 'hunt|pokemonId' -> { abates, intervalos, ms, ultimo }
  }

  // Ms online nesta abertura do hub (o que a conexão leve viu).
  // Fim do trecho online: se o jogo parou de mandar mensagens (PC dormindo, rede caída), conta só até a
  // última mensagem (+30 s de tolerância), e não até a hora em que o hub percebeu a queda.
  fimOnline(agora) {
    const m = this.metricas;
    if (!m.onlineDesde || !this.ultimaMsgJogo || this.ultimaMsgJogo < m.onlineDesde) return agora;
    return Math.min(agora, this.ultimaMsgJogo + 30_000);
  }

  msOnline(agora = this.agora()) {
    const m = this.metricas;
    return m.msOnline + (m.onlineDesde ? Math.max(0, this.fimOnline(agora) - m.onlineDesde) : 0);
  }

  mudar(status, motivo = '') {
    // Tempo online: o ritmo por hora é dividido só pelo tempo em que a conta esteve online aqui.
    const agora = this.agora();
    const m = this.metricas;
    if (this.status === 'online' && status !== 'online' && m.onlineDesde) { m.msOnline += Math.max(0, this.fimOnline(agora) - m.onlineDesde); m.onlineDesde = null; }
    if (status === 'online' && this.status !== 'online') m.onlineDesde = agora;
    this.status = status;
    this.motivo = motivo;
    this.emit('status', { nick: this.nick, status, motivo });
  }

  iniciar() {
    if (this.ws && this.ws.readyState <= 1) return;
    this.limparTimers();
    this.mudar(this.tentativas > 0 ? 'reconectando' : 'conectando');
    let ws;
    try {
      ws = this.criarSocket(this.url);
    } catch (erro) {
      this.mudar('reconectando', `falha ao abrir conexão: ${erro.message}`);
      this.agendarReconexao(0);
      return;
    }
    this.ws = ws;
    this.conexoes++;
    this.welcomeNestaConexao = false;
    this.vivoNestaConexao = false;
    this.captcha = null; // conexão nova: se a verificação ainda estiver pendente, o jogo pede de novo
    this.loginVivoEm = this.agora();
    this.ultimaMsgEm = this.agora();
    this.ultimaMsgJogo = this.agora();

    ws.on('open', () => {
      if (this.ws !== ws) return;
      this.loginVivoEm = this.agora();
      this.enviarBruto(P.mensagemHello({ nick: this.nick, token: this.token, dispositivo: this.dispositivo }));
    });
    ws.on('message', (dados) => this.aoMensagem(ws, dados));
    ws.on('close', (codigo, razao) => this.aoFechar(ws, codigo, String(razao ?? '')));
    ws.on('error', (erro) => this.emit('log', `${this.nick}: erro de conexão (${erro.code ?? erro.message})`));

    // ping 0 = quem manda o ping é a própria conexão (no Android, o lado nativo, que não dorme com a tela apagada).
    if (this.t.ping > 0) {
      this.timers.ping = setInterval(() => {
        if (this.ws?.readyState === 1) this.enviarBruto({ t: 'ping' });
      }, this.t.ping);
    }
    this.timers.vigia = setInterval(() => this.vigiar(), this.t.vigia);
  }

  vigiar() {
    if (this.ws?.readyState !== 1) return;
    const agora = this.agora();
    if (!this.welcomeNestaConexao) {
      const limite = this.vivoNestaConexao ? this.t.semWelcomeVivo : this.t.semWelcome;
      if (agora - this.loginVivoEm > limite) this.derrubar('sem welcome do servidor');
      return;
    }
    if (agora - this.ultimaMsgJogo > this.t.semJogo) this.derrubar('jogo parado há mais de 30 s');
  }

  derrubar(porque) {
    this.emit('log', `${this.nick}: ${porque}; reconectando`);
    try { this.ws?.close(); } catch { /* já fechada */ }
  }

  aoMensagem(ws, dados) {
    if (this.ws !== ws) return;
    let m;
    try { m = JSON.parse(String(dados)); } catch { return; }
    this.ultimaMsgEm = this.agora();
    if (m.t === 'pong') return;
    if (m.t === 'sessao.renovada') {
      if (typeof m.token === 'string' && m.token) {
        this.token = m.token;
        this.emit('token', { nick: this.nick, token: m.token });
      }
      return;
    }
    if (!P.TIPOS_SO_DO_GATEWAY.has(m.t)) this.ultimaMsgJogo = this.agora();
    switch (m.t) {
      case 'vivo':
        this.loginVivoEm = this.agora();
        this.vivoNestaConexao = true;
        return;
      case 'captcha.pedir':
        // Verificação de humano (Termos, seção 5): as ações da conta ficam suspensas até alguém confirmar no jogo.
        // Nunca respondemos o desafio: só paramos os comandos e avisamos.
        if (!this.captcha) {
          this.captcha = { desde: this.agora() };
          this.emit('log', `${this.nick}: o jogo pediu verificação de humano; os comandos desta conta ficam parados até você confirmar no jogo`);
          this.emit('captcha', { nick: this.nick, pedido: true });
        }
        return;
      case 'captcha.ok':
        if (this.captcha) {
          this.captcha = null;
          this.emit('log', `${this.nick}: verificação de humano confirmada`);
          this.emit('captcha', { nick: this.nick, pedido: false });
        }
        return;
      case 'onlineUnicos':
        // Resposta da janela "Treinadores online" (online.unicos, só leitura): pessoas únicas e o recorde.
        this.emit('onlineUnicos', { nick: this.nick, dados: limparOnlineUnicos(m, this.agora()) });
        return;
      case 'welcome':
        this.welcomeNestaConexao = true;
        this.tentativas = 0;
        this.conta = this.mesclar(m.estado ?? null);
        this.mudar('online');
        this.emit('welcome', { nick: this.nick, mensagem: m });
        return;
      case 'estado':
        this.conta = this.mesclar(m.estado ?? m);
        return;
      case 'market':
        // Regras do anúncio que o jogo manda (diária do anúncio de pokémon e dias): para o simulador do hub.
        if (m.taxaDiaria != null || m.diasMax != null) this.regrasMercado = { taxaDiaria: m.taxaDiaria ?? null, diasMin: m.diasMin ?? null, diasMax: m.diasMax ?? null };
        // Resposta da leitura do mercado (market.itens): só o resumo de preços interessa ao hub.
        if (m.aba === 'itens') this.emit('mercado', { nick: this.nick, resumo: m.resumo ?? {}, medias: m.medias ?? {}, em: this.agora() });
        // Tabela de Preços (market.historicoGlobal): vendas reais de pokémon dos últimos 30 dias.
        // Vitrine de pokémon (market.listar): anúncios abertos, uma página por vez.
        if (m.aba === 'vitrine' && Array.isArray(m.linhas)) this.anotarCampos('anuncio', m.linhas[0]);
        if (m.aba === 'vitrine') this.emit('mercadoVitrine', { nick: this.nick, pagina: Number(m.pagina) || 0, total: Number(m.total) || 0, porPagina: Number(m.porPagina) || 24, linhas: Array.isArray(m.linhas) ? m.linhas : [] });
        if (m.aba === 'historicoGlobal') this.emit('mercadoHistorico', { nick: this.nick, seq: m.seq ?? null, pagina: m.pagina ?? 0, temMais: !!m.temMais, linhas: Array.isArray(m.linhas) ? m.linhas : [] });
        // Cotação do "Comprar em quantidade" (market.cotarLote): para a compra pelo hub.
        if (m.aba === 'cotacaoLote') this.emit('mercadoCotacao', { nick: this.nick, cotacao: m });
        return;
      case 'convite':
        // Resposta do resgate de código do Discord (convite.resgatar): recusa ou marco com os prêmios.
        this.emit('convite', { nick: this.nick, recusa: m.recusa ?? null, marco: m.marco ?? null, premios: Array.isArray(m.premios) ? m.premios : [] });
        return;
      case 'chat.aviso':
        // Avisos do sistema no chat (entre eles os da tag IDLE do Discord): só a chave e os números.
        if (typeof m.chave === 'string') this.emit('avisoJogo', { nick: this.nick, chave: m.chave, params: { ...m, ...(m.params ?? {}) } });
        return;
      case 'torre':
        // Resposta da consulta da Torre (torre.info): só leitura, para o relógio da entrada do dia.
        this.torre = limparTorre(m, this.agora()) ?? this.torre ?? null;
        this.anotarCampos('torre', m.info);
        return;
      case 'guild':
        // Resposta do painel da Guerra de Guilds (guild.pvp.info): posição da guild e corte das 64.
        if (m.pvp) this.guerra = resumoDaGuerra(m.pvp, this.conta?.guild?.id ?? null, this.agora());
        if (m.pvp) this.anotarCampos('pvp', m.pvp);
        return;
      case 'batalha':
        for (const e of Array.isArray(m.ev) ? m.ev : []) {
          contarEvento(this.metricas, e);
          if (e?.k === 'capturado' && e.pokemon) this.anotarCaptura(e.pokemon);
          if (e?.k === 'morte' && e.quem === 'selvagem') { this.anotarAbate(); this.anotarXpDaHunt(e); }
          this.emit('evento', { nick: this.nick, evento: e });
        }
        return;
      case 'passe':
        // Resposta do resgate do Passe de Batalha: o dia e os prêmios que entraram.
        if (m.resgate) this.emit('passe', { nick: this.nick, resgate: m.resgate });
        return;
      case 'amigos': {
        // Mensagem privada de um amigo (tipo 1 é nota do sistema e não avisa; tipo 3 é desafio de batalha).
        const dm = m.dm;
        const meu = String(dm?.de ?? '').toLowerCase() === String(this.nick ?? '').toLowerCase();
        if (dm?.de && !meu && Number(dm.tipo) !== 1) this.emit('mensagem', { nick: this.nick, de: String(dm.de).slice(0, 40), tipo: 'amigo', desafio: Number(dm.tipo) === 3 });
        return;
      }
      case 'comercio': {
        // Mensagem numa conversa de comércio (anúncio do mercado).
        const msg = m.msg;
        const meuId = this.conta?.id ?? this.conta?.eu?.id ?? null;
        const minha = (meuId != null && msg?.deId === meuId) || String(msg?.de ?? '').toLowerCase() === String(this.nick ?? '').toLowerCase();
        if (msg?.de && !minha) this.emit('mensagem', { nick: this.nick, de: String(msg.de).slice(0, 40), tipo: 'comercio' });
        return;
      }
      case 'erro': {
        const situacao = P.ALERTAS[m.chave ?? ''];
        if (situacao) {
          this.mudar(situacao, m.chave);
          try { ws.close(); } catch { /* já fechada */ }
        } else {
          this.ultimoAviso = { chave: m.chave ?? null, texto: String(m.msg ?? m.texto ?? m.chave ?? '').slice(0, 200), em: this.agora() };
          this.emit('log', `${this.nick}: aviso do jogo ${m.chave ?? m.msg ?? ''}`);
          if (typeof m.chave === 'string') this.emit('avisoJogo', { nick: this.nick, chave: m.chave, params: { ...(m.params ?? {}) } });
        }
        return;
      }
      default:
        return;
    }
  }

  aoFechar(ws, codigo, razao) {
    if (this.ws !== ws) return;
    this.ws = null;
    this.limparTimers();
    if (codigo === P.FECHOU_ABERTA_EM_OUTRO_LUGAR) {
      this.mudar('aberta-em-outro-lugar', 'a conta foi aberta no navegador ou em outro aparelho');
      return;
    }
    if (codigo === P.FECHOU_BLOQUEIO) {
      this.mudar('bloqueada', razao || 'bloqueio do servidor');
      this.emit('bloqueio', { nick: this.nick, razao });
      return;
    }
    if (SEM_RECONEXAO.has(this.status)) return;
    this.quedas++;
    this.tentativas++;
    this.agendarReconexao(codigo);
  }

  agendarReconexao(codigo) {
    const espera = P.esperaDeReconexao({ tentativa: this.tentativas || 1, codigo, aleatorio: this.aleatorio });
    const ms = Math.round(espera * this.t.escalaEspera);
    this.mudar('reconectando', `nova tentativa em ${Math.round(ms / 100) / 10} s`);
    clearTimeout(this.timers.reconexao);
    this.timers.reconexao = setTimeout(() => this.iniciar(), ms);
  }

  // Usado só depois que o Guardião aprovou.
  enviar(msg) {
    if (this.ws?.readyState !== 1 || this.status !== 'online') return false;
    return this.enviarBruto(msg);
  }

  enviarBruto(msg) {
    try {
      this.ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  pausar(motivo = 'pausada pelo painel') {
    this.mudar('pausada', motivo);
    this.fecharSemReconectar();
  }

  retomar() {
    if (['banida', 'excluida', 'rede-banida', 'bloqueada'].includes(this.status)) return false;
    this.tentativas = 0;
    this.mudar('parada');
    this.iniciar();
    return true;
  }

  parar() {
    this.mudar('parada', 'hub encerrado');
    this.fecharSemReconectar();
  }

  fecharSemReconectar() {
    this.limparTimers();
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(1000); } catch { /* já fechada */ }
  }

  limparTimers() {
    clearInterval(this.timers.ping);
    clearInterval(this.timers.vigia);
    clearTimeout(this.timers.reconexao);
    this.timers = {};
  }

  // O que o painel mostra. Nunca inclui o token.
  // XP dos últimos 200 abates da hunt atual (zera ao trocar de hunt): o XP por abate só se compara com a base
  // da hunt em que foi feito, e a janela curta acompanha bônus que começam ou acabam.
  anotarXpDaHunt(e) {
    const slug = this.conta?.huntSlug;
    if (!slug || ehTorre(slug)) return;
    if (this.xpRecente?.slug !== slug) this.xpRecente = { slug, valores: [] };
    const v = this.xpRecente.valores;
    v.push(Number(e.xpTreinador ?? e.xp) || 0);
    if (v.length > 200) v.shift();
  }

  // { abates, xpTreinador } da janela da hunt atual, para o planejador.
  xpDaHuntAtual() {
    const r = this.xpRecente;
    if (!r || r.slug !== this.conta?.huntSlug) return null;
    return { abates: r.valores.length, xpTreinador: r.valores.reduce((a, b) => a + b, 0) };
  }

  anotarAbate(agora = this.agora()) {
    if (ehTorre(this.conta?.huntSlug)) return; // a Torre (XP ×5, andares que mudam) não entra no ritmo das hunts
    const chave = `${this.conta?.huntSlug ?? '?'}|${this.conta?.activeId ?? '?'}`;
    const b = this.porHunt.get(chave) ?? { abates: 0, intervalos: 0, ms: 0, ultimo: 0 };
    if (b.ultimo && agora - b.ultimo <= 60_000) { b.ms += agora - b.ultimo; b.intervalos++; }
    b.abates++;
    b.ultimo = agora;
    this.porHunt.set(chave, b);
  }

  /**
   * Lê na página da conta do jogo (/auth/conta, a mesma que a tela oficial chama ao abrir) qual versão dos
   * Termos a conta aceitou. Só leitura. Se o servidor devolver um token novo, ele passa a valer (como na tela).
   */
  async lerTermos({ fetch: buscar = globalThis.fetch } = {}) {
    if (!this.token || typeof buscar !== 'function') return null;
    const r = await buscar(`${this.origem}/auth/conta`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: this.origem, ...(this.userAgent ? { 'User-Agent': this.userAgent } : {}) },
      body: JSON.stringify({ token: this.token }),
    });
    if (!r.ok) { this.termos = { em: this.agora(), versao: undefined, erro: r.status }; return this.termos; }
    const c = await r.json().catch(() => ({}));
    if (typeof c.tokenNovo === 'string' && c.tokenNovo && c.tokenNovo !== this.token) {
      this.token = c.tokenNovo;
      this.emit('token', { nick: this.nick, token: c.tokenNovo });
    }
    this.termos = { em: this.agora(), versao: Object.hasOwn(c, 'termosVersao') ? (c.termosVersao ?? null) : undefined };
    return this.termos;
  }

  /**
   * Situação do voto diário do IdleHub (POST /idlehub/me com a sessão): a mesma leitura que a janela "Votar"
   * do jogo faz. Só lê; votar é na página do IdleHub, pelo navegador da pessoa.
   */
  async lerVoto({ fetch: buscar = globalThis.fetch } = {}) {
    if (!this.token || typeof buscar !== 'function') return null;
    const r = await buscar(`${this.origem}/idlehub/me`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', Origin: this.origem, ...(this.userAgent ? { 'User-Agent': this.userAgent } : {}) },
      body: JSON.stringify({ token: this.token }),
    });
    if (!r.ok) return { erro: r.status };
    return r.json().catch(() => null);
  }

  /** Abates por hora medidos numa hunt com um pokémon (null se ainda tem pouca amostra). */
  ritmoMedido(huntSlug, pokemonId, { minIntervalos = 100, minMs = 10 * 60_000 } = {}) {
    const b = this.porHunt.get(`${huntSlug}|${pokemonId}`);
    if (!b || b.intervalos < minIntervalos || b.ms < minMs) return b ? { pronto: false, abates: b.abates, minutos: b.ms / 60_000 } : null;
    return { pronto: true, abatesH: b.intervalos / (b.ms / 3_600_000), abates: b.abates, minutos: b.ms / 60_000 };
  }

  anotarCaptura(p) {
    const ivs = p.ivs && typeof p.ivs === 'object' ? Object.values(p.ivs).map(Number).filter(Number.isFinite) : [];
    this.capturas.unshift({
      em: this.agora(),
      id: p.id ?? null,
      speciesId: p.speciesId ?? null,
      nome: p.nome ?? null,
      nivel: p.level ?? null,
      qualidade: p.quality ?? null,
      potencia: p.potencia ?? null,
      ivMedio: ivs.length ? ivs.reduce((s, v) => s + v, 0) / ivs.length : null,
      ivs: p.ivs && typeof p.ivs === 'object' ? Object.fromEntries(['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'].map((k) => [k, Number(p.ivs[k]) || 0])) : null,
      nota: p.nota ?? null,
      shiny: !!p.shiny,
      looktypes: [p.shiny ? p.lookShiny : null, p.looktype].map(Number).filter((x) => x > 1), // ícone (shiny primeiro)
    });
    if (this.capturas.length > 200) this.capturas.length = 200;
  }

  moedasInicioDe(c) {
    if (!this.moedasInicio && c.gold != null) this.moedasInicio = { ouro: Number(c.gold) || 0, gemas: Number(c.orbs) || 0, diamantes: Number(c.diamonds) || 0 };
    return this.moedasInicio ?? null;
  }

  // Campos que o jogo mandou e o hub ainda não usa: uma linha no registro por tipo de resposta, só com os NOMES
  // (nunca os valores), para conferir o que veio num update do jogo.
  anotarCampos(onde, obj) {
    const novos = camposNovos(obj, CAMPOS_CONHECIDOS[onde]);
    if (!novos.length) return;
    this.camposVistos ??= new Set();
    const chave = `${onde}:${novos.join(',')}`;
    if (this.camposVistos.has(chave)) return;
    this.camposVistos.add(chave);
    this.emit('log', `${this.nick}: a resposta da ${ROTULO_CAMPOS[onde] ?? onde} trouxe campos que o hub ainda não usa: ${novos.join(', ')} (só os nomes)`);
  }

  resumo() {
    const c = this.conta ?? {};
    return {
      nick: this.nick,
      status: this.status,
      rotulo: ROTULOS[this.status] ?? this.status,
      motivo: this.motivo,
      mapa: c.huntSlug ?? null,
      noCentro: c.noCentro ?? null,
      ouro: c.gold ?? null,
      gemas: c.orbs ?? null,
      diamantes: c.diamonds ?? null,
      // Moedas na primeira vez que o estado chegou nesta abertura do hub (para o "+X nesta abertura").
      moedasInicio: this.moedasInicioDe(c),
      pokemonsNaConta: Array.isArray(c.pokemons) ? c.pokemons.length : null,
      // Níveis no cabeçalho da conta: o treinador e o pokémon que está caçando, com a fração do nível atual.
      nivel: Number.isFinite(Number(c.level)) && c.level != null ? Number(c.level) : null,
      nivelPct: fracaoDoNivel(c.xp, c.xpNivel, c.xpProximo),
      ativo: ativoDoResumo(c),
      equipe: equipeDoResumo(c),
      lives: {
        twitch: resumoLive(c.twitch, 'login'),
        kick: resumoLive(c.kick, 'slug'),
      },
      // VIP da loja (loja.vip/vipAte) e, à parte, o Passe Premium (passe.vipAte): produtos diferentes.
      vip: infoVip(c, this.agora()),
      premiumAte: Number(c.passe?.vipAte) || null,
      camposDoEstado: Object.keys(c).sort(),
      metricas: this.metricas,
      ritmo: ritmo(this.metricas, this.agora(), this.msOnline()),
      msOnline: this.msOnline(),
      conexoes: this.conexoes,
      quedas: this.quedas,
      torre: this.torre ?? null,
      guerra: this.guerra ?? null,
      // Verificação de humano pendente (desde quando) e o limite de pokémon (Depot e Coleção).
      captcha: this.captcha ?? null,
      teto: tetoDaConta(c),
      termosVersao: this.termos?.versao,
    };
  }
}
