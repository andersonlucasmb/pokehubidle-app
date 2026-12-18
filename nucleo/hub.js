// Orquestrador desta fase: liga as sessões, passa todo comando pelo Guardião
// e junta o que o painel mostra.

import { Emissor } from './emissor.js';
import { Guardiao } from './guardiao.js';
import { VERSAO_CONFERIDA } from './protocolo.js';
import { Sessao } from './sessao.js';

export class Hub extends Emissor {
  constructor({ config, criarSessao, medirMemoriaMB } = {}) {
    super();
    this.config = config;
    this.guardiao = new Guardiao(config.guardiao);
    this.sessoes = new Map();
    this.iniciadoEm = Date.now();
    this.criarSessao = criarSessao ?? ((opcoes) => new Sessao(opcoes));
    this.entradas = [];
    // Memória usada: o Node sabe medir; no Android a casca nativa informa (ou fica vazio).
    this.medirMemoriaMB = medirMemoriaMB ?? (() => (globalThis.process?.memoryUsage ? Math.round(globalThis.process.memoryUsage().rss / 1048576) : null));
  }

  carregar(contas) {
    const conferencia = this.guardiao.conferirContas(contas);
    if (!conferencia.ok) throw new Error(`Guardião recusou as contas: ${conferencia.motivo}`);
    for (const c of contas) this.registrar(c);
  }

  // Conta nova com o hub já rodando (ou sessão renovada de uma conta que já existe).
  adicionar(c) {
    const ordem = [...this.sessoes.keys()];
    const existente = this.sessoes.get(c.nick);
    const todas = ordem.filter((n) => n !== c.nick).map((nick) => ({ nick })).concat([{ nick: c.nick }]);
    const conferencia = this.guardiao.conferirContas(todas);
    if (!conferencia.ok) throw new Error(`Guardião recusou a conta: ${conferencia.motivo}`);
    if (existente) {
      existente.parar();
      this.sessoes.delete(c.nick);
    }
    const nova = this.registrar(c);
    if (existente) {
      // Entrar de novo na mesma conta mantém o lugar dela na lista.
      const sessoes = new Map(ordem.map((n) => [n, n === c.nick ? nova : this.sessoes.get(n)]));
      this.sessoes.clear();
      for (const [n, s] of sessoes) this.sessoes.set(n, s);
    }
    nova.iniciar();
  }

  // Tira a conta do hub: para a conexão e esquece a sessão (o cadastro em disco é com o cofre).
  remover(nick) {
    const s = this.sessoes.get(nick);
    if (!s) return false;
    try { s.parar(); } catch { /* já parada */ }
    s.removeAllListeners?.();
    this.sessoes.delete(nick);
    return true;
  }

  registrar(c) {
    const s = this.criarSessao({
      nick: c.nick, token: c.token, dispositivo: c.dispositivo,
      url: this.config.url, userAgent: this.config.userAgent, tempos: this.config.tempos,
    });
    s.on('status', (e) => this.emit('log', `${e.nick}: ${e.status}${e.motivo ? ` (${e.motivo})` : ''}`));
    s.on('status', (e) => this.emit('status', e)); // linha do tempo das quedas
    s.on('log', (texto) => this.emit('log', texto));
    s.on('token', (e) => this.emit('token', e));
    s.on('bloqueio', (e) => {
      // 4003 = conexão bloqueada (rede, provedor). As outras contas sairiam pela mesma rede: para tudo.
      this.pararTudo(`bloqueio do servidor em ${e.nick}`);
      for (const outra of this.sessoes.values()) if (outra !== s) outra.pausar('bloqueio em outra conta');
    });
    s.on('evento', (e) => this.emit('evento', e));
    s.on('mensagem', (e) => this.emit('mensagem', e));
    s.on('passe', (e) => this.emit('passe', e));
    s.on('welcome', (e) => this.emit('welcome', e));
    s.on('mercado', (e) => this.emit('mercado', e));
    s.on('mercadoHistorico', (e) => this.emit('mercadoHistorico', e));
    s.on('mercadoVitrine', (e) => this.emit('mercadoVitrine', e));
    for (const ev of ['mercadoCotacao', 'convite', 'avisoJogo', 'captcha', 'onlineUnicos']) s.on(ev, (e) => this.emit(ev, e));
    this.sessoes.set(c.nick, s);
    return s;
  }

  iniciar() {
    let atraso = 0;
    for (const s of this.sessoes.values()) {
      this.entradas.push(setTimeout(() => s.iniciar(), atraso));
      atraso += this.config.intervaloEntreContasMs ?? 3000;
    }
  }

  // Única porta de saída de comandos de jogo.
  comando(nick, msg) {
    const s = this.sessoes.get(nick);
    if (!s) return { ok: false, motivo: 'conta desconhecida' };
    // Verificação de humano pendente: o jogo suspendeu as ações da conta; nada sai até você confirmar no jogo.
    // A consulta de Treinadores online é só leitura e continua.
    if (s.captcha && msg?.t !== 'online.unicos') return { ok: false, motivo: 'verificação de humano pendente: confirme no jogo' };
    const d = this.guardiao.avaliar(nick, msg);
    if (!d.ok) return d;
    return s.enviar(msg) ? d : { ok: false, motivo: 'conta não está online' };
  }

  pararTudo(motivo) {
    this.guardiao.pararTudo(motivo);
    this.emit('log', `PARAR TUDO: ${motivo}`);
  }

  liberar() {
    this.guardiao.liberar();
  }

  acaoConta(nick, acao) {
    const s = this.sessoes.get(nick);
    if (!s) return false;
    if (acao === 'pausar') s.pausar('pausada pelo painel');
    else if (acao === 'retomar') return s.retomar();
    return true;
  }

  estadoParaPainel() {
    return {
      minutos: Math.floor((Date.now() - this.iniciadoEm) / 60_000),
      memoriaMB: this.medirMemoriaMB(),
      parado: this.guardiao.parado,
      versaoProtocolo: VERSAO_CONFERIDA,
      contas: [...this.sessoes.values()].map((s) => s.resumo()),
      guardiao: this.guardiao.registro,
    };
  }

  encerrar() {
    for (const t of this.entradas) clearTimeout(t);
    for (const s of this.sessoes.values()) s.parar();
  }
}
