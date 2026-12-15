// O que o núcleo precisa do Android, pela ponte nativa (plugin PokeHub):
// conexão com o jogo, login, cofre, serviço em primeiro plano e ajustes de bateria.
// A sessão das contas só passa pela memória e pelo cofre; nunca por log ou tela.

import { Emissor } from '../../nucleo/emissor.js';
import { PING_MS } from '../../nucleo/protocolo.js';
import { definirSocketPadrao } from '../../nucleo/sessao.js';

const ponte = () => {
  const p = globalThis.Capacitor?.Plugins?.PokeHub;
  if (!p) throw new Error('ponte do Android indisponível (abra pelo app instalado)');
  return p;
};

export const noAndroid = () => !!globalThis.Capacitor?.Plugins?.PokeHub;
/** Versão de PC (Electron): o preload marca a plataforma. */
export const noPc = () => globalThis.Capacitor?.plataforma === 'pc';

// Só no PC: CPU e memória por parte e o relatório flutuante.
export const pc = {
  monitor: () => ponte().monitor(),
  flutuante: (ligado) => ponte().flutuante({ ligado: !!ligado }),
  flutuanteDados: (linhas) => ponte().flutuanteDados({ linhas }),
  aoFecharFlutuante: (fn) => ponte().addListener('flutuante', fn),
};

// ---------- conexão com o jogo (interface igual à do pacote ws) ----------

const abertos = new Map();
let ouvindo = false;
let sequencia = 0;
let aoRede = null;

// Troca de rede: o lado nativo corta as conexões presas na rede antiga e avisa aqui.
export function aoMudarRede(fn) { aoRede = fn; }

function ouvirConexoes() {
  if (ouvindo) return;
  ouvindo = true;
  ponte().addListener('conexao', (e) => {
    if (e.tipo === 'rede') { aoRede?.(e.texto ?? 'a rede mudou'); return; }
    abertos.get(e.id)?.aoEvento(e);
  });
}

export class SocketNativo extends Emissor {
  constructor(url, { origem, userAgent } = {}) {
    super();
    this.id = `c${++sequencia}-${Date.now().toString(36)}`;
    this.readyState = 0;
    abertos.set(this.id, this);
    ouvirConexoes();
    // O ping de 25 s vai pelo lado nativo: com a tela apagada, os relógios da tela atrasam.
    ponte().abrir({ id: this.id, url, origem, userAgent, pingTexto: JSON.stringify({ t: 'ping' }), pingMs: PING_MS })
      .catch((erro) => this.aoEvento({ tipo: 'fechado', codigo: 1006, razao: erro?.message ?? 'falha ao abrir' }));
  }

  aoEvento(e) {
    switch (e.tipo) {
      case 'aberto':
        this.readyState = 1;
        this.emit('open');
        break;
      case 'mensagem':
        this.emit('message', e.texto ?? '');
        break;
      case 'erro':
        if (this.listenerCount('error')) this.emit('error', { message: e.erro ?? 'erro de conexão' });
        break;
      case 'fechado':
        if (this.readyState === 3) return;
        this.readyState = 3;
        abertos.delete(this.id);
        this.emit('close', Number(e.codigo) || 1006, e.razao ?? '');
        break;
      default:
    }
  }

  send(texto) {
    if (this.readyState !== 1) throw new Error('conexão não está aberta');
    ponte().enviar({ id: this.id, texto: String(texto) }).catch(() => {});
  }

  close(codigo = 1000, razao = '') {
    if (this.readyState >= 2) return;
    this.readyState = 2;
    ponte().fechar({ id: this.id, codigo, razao: String(razao ?? '') }).catch(() => {});
  }
}

export function registrarConexao() {
  definirSocketPadrao((url, opcoes) => new SocketNativo(url, opcoes));
}

// ---------- cofre das contas ----------

const CHAVE_CONTA = 'conta/';

export const cofre = {
  async contas() {
    const { chaves } = await ponte().cofreChaves();
    const lista = [];
    for (const k of chaves.filter((c) => c.startsWith(CHAVE_CONTA))) {
      try {
        const { valor } = await ponte().cofreLer({ chave: k });
        const c = valor ? JSON.parse(valor) : null;
        if (c?.nick && c?.token && c?.dispositivo) lista.push(c);
      } catch { /* entrada ilegível: fica de fora */ }
    }
    // A ordem em que as contas entraram no app.
    return lista.sort((a, b) => (a.desde ?? 0) - (b.desde ?? 0));
  },
  async guardarConta({ nick, token, dispositivo, desde }) {
    await ponte().cofreGuardar({ chave: CHAVE_CONTA + encodeURIComponent(nick), valor: JSON.stringify({ nick, token, dispositivo, desde: desde ?? Date.now() }) });
  },
  async apagarConta(nick) {
    await ponte().cofreApagar({ chave: CHAVE_CONTA + encodeURIComponent(nick) });
  },
  // Segredos dos avisos de fora (webhook do Discord, token do bot do Telegram): cifrados, nunca no armazém.
  async lerSegredo(nome) {
    const { valor } = await ponte().cofreLer({ chave: `segredo/${nome}` });
    return valor ? JSON.parse(valor) : null;
  },
  guardarSegredo: (nome, valor) => ponte().cofreGuardar({ chave: `segredo/${nome}`, valor: JSON.stringify(valor) }),
  apagarSegredo: (nome) => ponte().cofreApagar({ chave: `segredo/${nome}` }),
};

// ---------- armazém (dados do jogo e preferências; nunca a sessão) ----------

export const armazem = {
  async ler(chave) {
    const r = await ponte().armazemLer({ chave });
    return r.existe ? { texto: r.texto, em: Number(r.em) || 0 } : null;
  },
  gravar: (chave, texto) => ponte().armazemGravar({ chave, texto: String(texto) }),
  apagar: (chave) => ponte().armazemApagar({ chave }),
  chaves: async (prefixo = '') => (await ponte().armazemChaves({ prefixo })).chaves,
};

// fetch pelo lado nativo (a WebView esbarra no CORS do site): os dados públicos do jogo e as duas
// leituras da conta (Termos e voto). Interface igual à do fetch, no que o núcleo usa.
export async function buscar(url, opcoes = {}) {
  const r = await ponte().buscar({
    url: String(url),
    metodo: opcoes.method ?? 'GET',
    cabecalhos: opcoes.headers ?? {},
    ...(opcoes.body != null ? { corpo: String(opcoes.body) } : {}),
  });
  const texto = r.texto ?? '';
  return { ok: !!r.ok, status: Number(r.status) || 0, text: async () => texto, json: async () => JSON.parse(texto) };
}

// ---------- lives (players atrás da tela do app) ----------

export const livesNativas = {
  abrir: (lugar, plataforma, canal, qualidade) => ponte().livesAbrir({ lugar, plataforma, canal, qualidade: qualidade ?? '' }),
  fechar: (lugar) => ponte().livesFechar({ lugar }),
  async ler(lugar, plataforma, pegarBau) {
    const r = await ponte().livesLer({ lugar, plataforma, pegarBau: !!pegarBau });
    try { return JSON.parse(r.json); } catch { return null; }
  },
  entrar: (plataforma) => ponte().livesEntrar({ plataforma }),
  memoria: () => ponte().livesMemoria(),
  // Leituras feitas pelo lado nativo (no celular continuam com o app minimizado). No PC: { nativo: false }.
  async fila(pegarBau) {
    const r = await ponte().livesFila({ pegarBau: !!pegarBau });
    if (!r?.nativo) return null;
    return (Array.isArray(r.leituras) ? r.leituras : []).map((x) => {
      let dados = null;
      try { dados = JSON.parse(x.json); } catch { dados = null; }
      return { lugar: Number(x.lugar), plataforma: x.plataforma, canal: x.canal, em: Number(x.em) || Date.now(), r: dados };
    });
  },
  fundo: () => ponte().livesFundo(),
  pedirFundo: () => ponte().livesPedirFundo(),
};

// ---------- o resto da ponte ----------

export const android = {
  entrar: () => ponte().entrar(),
  userAgent: async () => (await ponte().userAgent()).valor,
  servico: (ativo, texto) => ponte().servico({ ativo, texto }),
  bateria: () => ponte().bateria(),
  pedirSemOtimizacao: () => ponte().pedirSemOtimizacao(),
  abrirInicioAutomatico: () => ponte().abrirInicioAutomatico(),
  abrirAjustesDoApp: () => ponte().abrirAjustesDoApp(),
  pedirNotificacoes: () => ponte().pedirNotificacoes(),
  notificar: (aviso) => ponte().notificar({ chave: aviso.chave ?? `${aviso.tipo}:${aviso.titulo}`, titulo: aviso.titulo, texto: aviso.texto ?? '' }),
  vpn: () => ponte().vpn(),
  salvarArquivo: (nome, texto) => ponte().salvarArquivo({ nome, texto }),
  abrirPagina: (url) => ponte().abrirPagina({ url }),
  medicao: () => ponte().medicao(),
  verJogo: ({ nick, token, dispositivo, podeVincular }) => ponte().verJogo({ nick, token, dispositivo, podeVincular: !!podeVincular }),
};
