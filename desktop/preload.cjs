// Ponte da versão de PC: expõe para as telas o mesmo "Capacitor.Plugins.PokeHub" do Android.
// Cada método vira um pedido ao processo principal; os eventos (conexões, rede) voltam por 'pokehub:evento'.
const { contextBridge, ipcRenderer } = require('electron');

const NOMES = ['abrir', 'enviar', 'fechar', 'userAgent', 'entrar', 'verJogo', 'cofreGuardar', 'cofreLer', 'cofreApagar', 'cofreChaves',
  'armazemLer', 'armazemGravar', 'armazemApagar', 'armazemChaves', 'buscar', 'servico', 'bateria', 'pedirSemOtimizacao',
  'abrirInicioAutomatico', 'abrirAjustesDoApp', 'pedirNotificacoes', 'notificar', 'vpn', 'medicao', 'salvarArquivo', 'abrirPagina',
  'livesAbrir', 'livesFechar', 'livesLer', 'livesEntrar', 'livesMemoria', 'livesFila', 'livesFundo', 'livesPedirFundo', 'monitor', 'flutuante', 'flutuanteDados'];

const ouvintes = {};
ipcRenderer.on('pokehub:evento', (_e, { nome, dados }) => { for (const f of ouvintes[nome] ?? []) f(dados); });

const limpar = (erro) => new Error(String(erro?.message ?? erro).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
const PokeHub = Object.fromEntries(NOMES.map((n) => [n, (args) => ipcRenderer.invoke('pokehub', n, args ?? {}).catch((e) => { throw limpar(e); })]));
PokeHub.addListener = (nome, fn) => {
  (ouvintes[nome] ??= []).push(fn);
  return { remove: () => { ouvintes[nome] = (ouvintes[nome] ?? []).filter((x) => x !== fn); } };
};

contextBridge.exposeInMainWorld('Capacitor', { Plugins: { PokeHub }, plataforma: 'pc' });
