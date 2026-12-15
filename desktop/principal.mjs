// Versão de PC do PokeHubIdle: o mesmo app do celular (telas em web/, núcleo em nucleo/) dentro do Electron.
// Este processo faz no PC o papel da parte nativa do Android (o plugin PokeHub): conexões com o jogo,
// cofre, armazém, login, tela do jogo, avisos, backup e lives. As telas não sabem a diferença.
// Regras de sempre: login feito por você, sessão só no cofre do Windows (nunca em log), compras só com o
// seu toque (quem confere é o Guardião, no núcleo), sem VPN.

import { BrowserWindow, Notification, app, ipcMain, protocol, safeStorage, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { networkInterfaces, hostname, homedir } from 'node:os';
import { dirname, extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import WebSocket from 'ws';
import { armazemEmPasta } from '../adaptadores/node/armazem.js';
import { COMANDO_WINDOWS, adaptadoresDoLinux, adaptadoresDoWindows, avaliarVpn } from '../nucleo/vpn.js';
import { scriptDeLeitura, urlChat, urlPlayer } from './lives-pc.js';

const RAIZ = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(RAIZ, 'www');
const DADOS = process.env.POKEHUB_DADOS || join(app.getPath('userData'), 'dados');
const ORIGEM_JOGO = 'https://pokeidle.io';
mkdirSync(DADOS, { recursive: true });

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

let janela = null;
let flutuante = null; // relatório flutuante (sempre por cima)
const enviarEvento = (nome, dados) => { if (janela && !janela.isDestroyed()) janela.webContents.send('pokehub:evento', { nome, dados }); };

// ---------- conexões com o jogo (ws com Origin e User-Agent; o ping de 25 s sai daqui) ----------

const conexoes = new Map();
function abrirConexao({ id, url, origem, userAgent, pingTexto, pingMs }) {
  if (!id || !/^wss:\/\/pokeidle\.io(\/|$)/.test(String(url))) throw new Error('endereço fora do jogo');
  const ws = new WebSocket(url, { headers: { Origin: origem || ORIGEM_JOGO, ...(userAgent ? { 'User-Agent': userAgent } : {}) } });
  const c = { ws, ping: null };
  conexoes.set(id, c);
  const emitir = (tipo, extra = {}) => enviarEvento('conexao', { id, tipo, ...extra });
  ws.on('open', () => {
    if (pingTexto && pingMs > 0) c.ping = setInterval(() => { if (ws.readyState === 1) ws.send(pingTexto); }, pingMs);
    emitir('aberto');
  });
  ws.on('message', (d) => emitir('mensagem', { texto: String(d) }));
  ws.on('error', (e) => emitir('erro', { erro: e?.message ?? 'erro de conexão' }));
  ws.on('close', (codigo, razao) => {
    clearInterval(c.ping);
    conexoes.delete(id);
    emitir('fechado', { codigo, razao: String(razao ?? '') });
  });
}

// ---------- cofre (sessões cifradas pelo Windows; nunca em log) ----------

const ARQUIVO_COFRE = join(DADOS, 'cofre.json');
const cofreLido = () => { try { return JSON.parse(readFileSync(ARQUIVO_COFRE, 'utf8')); } catch { return {}; } };
function cifrar(texto) {
  if (safeStorage.isEncryptionAvailable()) return `s:${safeStorage.encryptString(texto).toString('base64')}`;
  if (process.env.POKEHUB_COFRE_TESTE === '1') return `t:${Buffer.from(texto).toString('base64')}`; // só nos testes
  throw new Error('o cofre do sistema não está disponível');
}
function decifrar(v) {
  if (v.startsWith('s:')) return safeStorage.decryptString(Buffer.from(v.slice(2), 'base64'));
  if (v.startsWith('t:') && process.env.POKEHUB_COFRE_TESTE === '1') return Buffer.from(v.slice(2), 'base64').toString('utf8');
  throw new Error('entrada do cofre ilegível');
}

// ---------- telas de login e do jogo ----------

const LER_SESSAO = `(() => { try { const s = JSON.parse(localStorage.getItem('sessao') || 'null'); if (!s || !s.token || !s.nick) return null;
  return { nick: s.nick, token: s.token, dispositivo: localStorage.getItem('id-dispositivo') }; } catch { return null; } })()`;

function entrar() {
  return new Promise((resolve, reject) => {
    const w = new BrowserWindow({ width: 480, height: 820, title: 'Entrar no PokeIdle', parent: janela, autoHideMenuBar: true, webPreferences: { partition: 'persist:pokeidle-entrada' } });
    let pronto = false;
    const vigia = setInterval(async () => {
      if (w.isDestroyed()) return;
      const s = await w.webContents.executeJavaScript(LER_SESSAO, true).catch(() => null);
      if (s?.token && s?.nick && s?.dispositivo && !pronto) {
        pronto = true;
        await w.webContents.executeJavaScript("localStorage.removeItem('sessao')", true).catch(() => {});
        clearInterval(vigia);
        resolve(s);
        w.close();
      }
    }, 1500);
    w.on('closed', () => { clearInterval(vigia); if (!pronto) reject(new Error('Janela fechada antes do login.')); });
    w.loadURL(`${ORIGEM_JOGO}/app`);
  });
}

const jogos = new Set(); // janelas "Ver o jogo" abertas (para o Monitor)
function verJogo({ nick, token, dispositivo, podeVincular }) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ width: 1100, height: 800, title: `PokeIdle · ${nick}`, autoHideMenuBar: true, webPreferences: { partition: 'persist:pokeidle-jogo' } });
    jogos.add(w);
    w.on('closed', () => jogos.delete(w));
    // O bônus das lives vale só para a conta principal.
    w.webContents.session.webRequest.onBeforeRequest({ urls: ['https://id.twitch.tv/oauth2/*', 'https://id.kick.com/oauth/*'] }, (_d, responder) => responder({ cancel: !podeVincular }));
    let saindo = false;
    w.on('close', async (ev) => {
      if (saindo) return;
      ev.preventDefault();
      saindo = true;
      const s = await w.webContents.executeJavaScript(LER_SESSAO, true).catch(() => null);
      await w.webContents.executeJavaScript("localStorage.removeItem('sessao')", true).catch(() => {});
      resolve(s?.token ? { token: s.token } : {});
      w.destroy();
    });
    (async () => {
      await w.loadURL(`${ORIGEM_JOGO}/terms`);
      await w.webContents.executeJavaScript(`localStorage.setItem('sessao', ${JSON.stringify(JSON.stringify({ nick, token }))}); localStorage.setItem('id-dispositivo', ${JSON.stringify(dispositivo ?? '')}); true`, true);
      await w.loadURL(`${ORIGEM_JOGO}/app`);
    })().catch(() => {});
  });
}

// ---------- lives (janelas escondidas, com o som da "aba" desligado, como no hub) ----------

const lives = new Map();
function fecharLive(lugar) {
  const l = lives.get(lugar);
  if (!l) return;
  lives.delete(lugar);
  for (const w of [l.player, l.chat]) if (w && !w.isDestroyed()) w.destroy();
}
function abrirLive({ lugar, plataforma, canal, qualidade }) {
  if (!(lugar >= 0 && lugar <= 3) || !['twitch', 'kick'].includes(plataforma) || !/^[A-Za-z0-9_-]{1,40}$/.test(canal)) throw new Error('lugar, plataforma ou canal inválido');
  fecharLive(lugar);
  const tela = () => {
    const w = new BrowserWindow({ show: false, width: 480, height: 270, webPreferences: { partition: 'persist:lives', backgroundThrottling: false } });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', (ev, url) => { if (!/^https:\/\/([a-z0-9-]+\.)*(twitch\.tv|kick\.com)\//.test(url)) ev.preventDefault(); });
    return w;
  };
  const player = tela();
  player.webContents.setAudioMuted(true);
  player.loadURL(urlPlayer(plataforma, canal, qualidade, { mudo: false }));
  const chat = tela();
  chat.loadURL(urlChat(plataforma, canal));
  lives.set(lugar, { player, chat, plataforma });
}

function entrarNaLive(plataforma) {
  return new Promise((resolve) => {
    const w = new BrowserWindow({ width: 520, height: 820, title: plataforma === 'twitch' ? 'Entrar na Twitch' : 'Entrar na Kick', parent: janela, autoHideMenuBar: true, webPreferences: { partition: 'persist:lives' } });
    w.on('closed', () => resolve());
    w.loadURL(plataforma === 'twitch' ? 'https://www.twitch.tv/login' : 'https://kick.com/');
  });
}

// ---------- VPN ----------

function lerVpn() {
  return new Promise((resolve) => {
    const fim = (adaptadores) => {
      const r = avaliarVpn({ adaptadores });
      resolve({ vpn: !!r.vpn, nomes: r.nomes ?? [], motivos: r.motivos ?? [] });
    };
    if (process.platform === 'win32') {
      execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', COMANDO_WINDOWS], { timeout: 15_000, windowsHide: true }, (erro, saida) => fim(erro ? [] : adaptadoresDoWindows(saida)));
    } else {
      let rotas = '';
      try { rotas = readFileSync('/proc/net/route', 'utf8'); } catch { /* sem /proc */ }
      fim(adaptadoresDoLinux(networkInterfaces(), rotas));
    }
  });
}

// ---------- os métodos da ponte (os mesmos nomes do plugin do Android) ----------

const armazem = armazemEmPasta(join(DADOS, 'armazem'));
const ENDERECOS_POST = new Set([`${ORIGEM_JOGO}/auth/conta`, `${ORIGEM_JOGO}/idlehub/me`]);
// Aviso de versão nova: a última versão publicada e a página de versões do PokeHubIdle no GitHub.
const ULTIMA_VERSAO = 'https://api.github.com/repos/andersonlucasmb/pokehubidle-app/releases/latest';
const PAGINA_VERSOES = 'https://github.com/andersonlucasmb/pokehubidle-app/releases';
const LINK_INDICACAO = 'https://pokeidle.io/?ref=HAJ4EJQ'; // Apoie: o link de indicação do autor
// Avisos de fora que você configurou: o webhook do seu canal do Discord e o seu bot do Telegram.
const DISCORD_WEBHOOK = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,100}$/;
const TELEGRAM_ENVIO = /^https:\/\/api\.telegram\.org\/bot\d{5,15}:[\w-]{30,60}\/(sendMessage|sendPhoto)$/;
const TELEGRAM_CHAT = /^https:\/\/api\.telegram\.org\/bot\d{5,15}:[\w-]{30,60}\/getUpdates\?[\w=&%-]{0,120}$/;

const metodos = {
  abrir: (a) => { abrirConexao(a); return {}; },
  enviar: ({ id, texto }) => { const c = conexoes.get(id); const ok = c?.ws.readyState === 1; if (ok) c.ws.send(String(texto)); return { ok }; },
  fechar: ({ id, codigo, razao }) => { const c = conexoes.get(id); try { c?.ws.close(codigo >= 1000 && codigo < 5000 && ![1004, 1005, 1006, 1015].includes(codigo) ? codigo : 1000, razao ?? ''); } catch { c?.ws.terminate(); } setTimeout(() => { if (conexoes.get(id) === c) c?.ws.terminate(); }, 3000); return {}; },
  userAgent: () => ({ valor: session.defaultSession.getUserAgent().replace(/\s*Electron\/\S+/, '').replace(/\s*pokehubidle-app\/\S+/i, '') }),
  entrar: () => entrar(),
  verJogo: (a) => verJogo(a),
  cofreGuardar: ({ chave, valor }) => { const c = cofreLido(); c[chave] = cifrar(String(valor)); writeFileSync(ARQUIVO_COFRE, JSON.stringify(c)); return {}; },
  cofreLer: ({ chave }) => { const v = cofreLido()[chave]; return { valor: v ? decifrar(v) : null }; },
  cofreApagar: ({ chave }) => { const c = cofreLido(); delete c[chave]; writeFileSync(ARQUIVO_COFRE, JSON.stringify(c)); return {}; },
  cofreChaves: () => ({ chaves: Object.keys(cofreLido()).sort() }),
  armazemLer: async ({ chave }) => { const r = await armazem.ler(chave); return r ? { existe: true, texto: r.texto, em: r.em } : { existe: false }; },
  armazemGravar: async ({ chave, texto }) => { await armazem.gravar(chave, texto); return {}; },
  armazemApagar: async ({ chave }) => { await armazem.apagar(chave); return {}; },
  armazemChaves: async ({ prefixo }) => ({ chaves: await armazem.chaves(prefixo ?? '') }),
  buscar: async ({ url, metodo = 'GET', cabecalhos = {}, corpo }) => {
    const leitura = metodo === 'GET' && (/^https:\/\/(pokeidle\.io|pokeidleguide\.io)\//.test(url) || url === ULTIMA_VERSAO);
    const fora = (metodo === 'POST' && (DISCORD_WEBHOOK.test(url) || TELEGRAM_ENVIO.test(url))) || (metodo === 'GET' && TELEGRAM_CHAT.test(url));
    const consulta = metodo === 'POST' && (ENDERECOS_POST.has(url) || fora);
    if (!leitura && !consulta && !fora) throw new Error('endereço fora do jogo');
    const headers = Object.fromEntries(Object.entries(cabecalhos ?? {}).filter(([k]) => !/^content-type$/i.test(k)));
    const r = await fetch(url, consulta ? { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: String(corpo ?? '{}') } : { headers });
    return { ok: r.ok, status: r.status, texto: await r.text() };
  },
  servico: ({ ativo }) => ({ rodando: !!ativo }),
  bateria: () => ({ semOtimizacao: true, fabricante: 'PC', modelo: hostname(), android: '', notificacoes: Notification.isSupported(), pc: true }),
  pedirSemOtimizacao: () => ({}),
  abrirInicioAutomatico: () => ({}),
  abrirAjustesDoApp: () => ({}),
  pedirNotificacoes: () => ({ ok: Notification.isSupported() }),
  notificar: ({ titulo, texto }) => { if (Notification.isSupported()) new Notification({ title: titulo ?? 'PokeHubIdle', body: texto ?? '' }).show(); return {}; },
  vpn: () => lerVpn(),
  medicao: () => ({ em: Date.now(), bateria: null, carregando: true, bytes: 0, rede: 'wifi' }),
  abrirPagina: async ({ url }) => {
    if (!(url === PAGINA_VERSOES || String(url).startsWith(`${PAGINA_VERSOES}/`) || url === LINK_INDICACAO)) throw new Error('endereço fora da página de versões');
    await shell.openExternal(url);
    return {};
  },
  salvarArquivo: ({ nome, texto }) => {
    const pasta = join(homedir(), 'Downloads', 'PokeHubIdle');
    mkdirSync(pasta, { recursive: true });
    const arquivo = join(pasta, String(nome).replace(/[^\w.-]/g, '_'));
    writeFileSync(arquivo, String(texto));
    return { onde: arquivo };
  },
  livesAbrir: (a) => { abrirLive(a); return {}; },
  livesFechar: ({ lugar }) => { if (lugar == null || lugar < 0) for (const k of [...lives.keys()]) fecharLive(k); else fecharLive(lugar); return {}; },
  livesLer: async ({ lugar, plataforma, pegarBau }) => {
    const l = lives.get(lugar);
    if (!l || l.chat.isDestroyed()) throw new Error('lugar sem live');
    const r = await l.chat.webContents.executeJavaScript(scriptDeLeitura(plataforma, !!pegarBau), true);
    return { json: JSON.stringify(r ?? null) };
  },
  livesEntrar: ({ plataforma }) => entrarNaLive(plataforma === 'twitch' ? 'twitch' : 'kick').then(() => ({})),
  // Monitor (como no hub): CPU e memória por parte, em % e MB. Só leitura.
  monitor: () => {
    const porPid = new Map(app.getAppMetrics().map((m) => [m.pid, { cpu: m.cpu?.percentCPUUsage ?? 0, mb: (m.memory?.workingSetSize ?? 0) / 1024, tipo: m.type }]));
    const soma = (wcs) => wcs.reduce((t, wc) => { const x = porPid.get(wc.getOSProcessId()); return x ? { cpu: t.cpu + x.cpu, mb: t.mb + x.mb } : t; }, { cpu: 0, mb: 0 });
    const vivas = (lista) => lista.filter((w) => w && !w.isDestroyed()).map((w) => w.webContents);
    const telaDoApp = soma(vivas([janela, flutuante]));
    const jogo = soma(vivas([...jogos]));
    const twitch = soma(vivas([...lives.values()].filter((l) => l.plataforma === 'twitch').flatMap((l) => [l.player, l.chat])));
    const kick = soma(vivas([...lives.values()].filter((l) => l.plataforma === 'kick').flatMap((l) => [l.player, l.chat])));
    const total = [...porPid.values()].reduce((t, x) => ({ cpu: t.cpu + x.cpu, mb: t.mb + x.mb }), { cpu: 0, mb: 0 });
    const resto = { cpu: Math.max(0, total.cpu - telaDoApp.cpu - jogo.cpu - twitch.cpu - kick.cpu), mb: Math.max(0, total.mb - telaDoApp.mb - jogo.mb - twitch.mb - kick.mb) };
    const r = (x) => ({ cpu: Math.round(x.cpu * 10) / 10, mb: Math.round(x.mb) });
    return { disponivel: true, total: r(total), partes: [{ nome: 'Tela do app', ...r(telaDoApp) }, { nome: 'Conexões e o resto', ...r(resto) }, { nome: 'Tela do jogo', ...r(jogo) }, { nome: 'Twitch', ...r(twitch) }, { nome: 'Kick', ...r(kick) }] };
  },
  // Relatório flutuante: janela pequena, sempre por cima, só com as linhas que a tela manda.
  flutuante: ({ ligado }) => {
    if (!ligado) { if (flutuante && !flutuante.isDestroyed()) flutuante.destroy(); flutuante = null; return { ligado: false }; }
    if (flutuante && !flutuante.isDestroyed()) { flutuante.showInactive(); return { ligado: true }; }
    flutuante = new BrowserWindow({
      width: 300, height: 190, minWidth: 220, minHeight: 90, alwaysOnTop: true, frame: false, resizable: true, skipTaskbar: true, show: false, backgroundColor: '#1d1a2b', title: 'PokeHubIdle · resumo',
      webPreferences: { preload: join(RAIZ, 'desktop', 'flutuante.cjs'), contextIsolation: true, sandbox: true },
    });
    flutuante.setAlwaysOnTop(true, 'floating');
    flutuante.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    flutuante.webContents.on('will-navigate', (ev) => ev.preventDefault());
    flutuante.on('closed', () => { flutuante = null; enviarEvento('flutuante', { ligado: false }); });
    flutuante.once('ready-to-show', () => flutuante?.showInactive());
    flutuante.loadFile(join(RAIZ, 'desktop', 'flutuante.html'));
    return { ligado: true };
  },
  flutuanteDados: ({ linhas }) => {
    if (flutuante && !flutuante.isDestroyed()) flutuante.webContents.send('flutuante:dados', Array.isArray(linhas) ? linhas.slice(0, 12) : []);
    return {};
  },
  // No PC a tela do app não dorme: a leitura das lives é feita por ela (livesLer). Sem fila nativa.
  livesFila: () => ({ nativo: false, leituras: [] }),
  livesFundo: () => ({ disponivel: false, permitido: true }),
  livesPedirFundo: () => ({}),
  // Memória das janelas de live (player e chat), somada por plataforma, em MB. Só leitura.
  livesMemoria: () => {
    const porPid = new Map(app.getAppMetrics().map((m) => [m.pid, (m.memory?.workingSetSize ?? 0) / 1024]));
    const r = { twitch: 0, kick: 0, lugares: 0 };
    for (const l of lives.values()) {
      for (const w of [l.player, l.chat]) if (w && !w.isDestroyed()) r[l.plataforma] += porPid.get(w.webContents.getOSProcessId()) ?? 0;
      r.lugares++;
    }
    return { twitch: Math.round(r.twitch), kick: Math.round(r.kick), lugares: r.lugares, disponivel: true };
  },
};
export const NOMES_DA_PONTE = Object.keys(metodos);

ipcMain.handle('pokehub', async (ev, nome, args) => {
  if (ev.sender !== janela?.webContents) throw new Error('pedido de fora da tela do app');
  const f = metodos[nome];
  if (!f) throw new Error(`método desconhecido: ${nome}`);
  return f(args ?? {});
});

// ---------- janela ----------

const TIPOS = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.txt': 'text/plain' };

app.whenReady().then(() => {
  if (!existsSync(join(WWW, 'index.html'))) {
    console.error('Falta a pasta www/: rode "npm run web" antes.');
    app.quit();
    return;
  }
  protocol.handle('app', async (req) => {
    const u = new URL(req.url);
    const caminho = normalize(join(WWW, decodeURIComponent(u.pathname === '/' ? '/index.html' : u.pathname)));
    if (!caminho.startsWith(WWW + sep)) return new Response('fora', { status: 403 });
    try {
      return new Response(await readFile(caminho), { headers: { 'content-type': TIPOS[extname(caminho)] ?? 'application/octet-stream' } });
    } catch { return new Response('não achei', { status: 404 }); }
  });
  janela = new BrowserWindow({
    width: 1366, height: 820, minWidth: 360, title: 'PokeHubIdle', autoHideMenuBar: true, backgroundColor: '#22348f',
    icon: join(RAIZ, 'desktop', 'icone.png'),
    webPreferences: { preload: join(RAIZ, 'desktop', 'preload.cjs'), contextIsolation: true, sandbox: true, backgroundThrottling: false },
  });
  janela.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  janela.webContents.on('will-navigate', (ev) => ev.preventDefault());
  janela.on('closed', () => {
    janela = null;
    for (const c of conexoes.values()) { try { c.ws.terminate(); } catch { /* fechada */ } }
    for (const k of [...lives.keys()]) fecharLive(k);
    if (flutuante && !flutuante.isDestroyed()) flutuante.destroy();
    app.quit();
  });
  janela.loadURL('app://pokehubidle/index.html');
  if (process.env.POKEHUB_TESTE_PC) import(process.env.POKEHUB_TESTE_PC).then((m) => m.default({ app, janela, metodos })).catch((e) => { console.error(e); app.exit(1); });
});

app.on('window-all-closed', () => app.quit());
