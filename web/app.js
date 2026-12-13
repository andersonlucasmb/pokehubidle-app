/* global document, confirm */
// Etapa 2: login, cofre e as contas conectadas pelo lado nativo, com a tela apagada.
// As telas completas (cartões, hunt, Onde caçar, avisos) chegam na etapa 3.

import { VERSAO } from './versao.js';
import { Hub } from './nucleo/hub.js';
import { montarConfig } from './nucleo/config-padrao.js';
import { android, cofre, noAndroid, registrarConexao } from './adaptadores/android/plataforma.js';

const $ = (id) => document.getElementById(id);
const LIMITE = 4;
const LIGADAS = new Set(['online', 'conectando', 'reconectando']);
const FALHAS = new Set(['bloqueada', 'rede-banida', 'rede-cheia', 'sessao-invalida', 'banida', 'excluida', 'sem-nick']);

let hub = null;
const dados = new Map(); // nick -> { nick, token, dispositivo, desde } (só em memória e no cofre)
const registro = [];
let textoDoServico = null;

// ---------- registro na tela (nunca leva a sessão) ----------

const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function anotar(texto) {
  registro.unshift(`${hora()} ${texto}`);
  if (registro.length > 120) registro.length = 120;
  const ol = $('registro');
  ol.replaceChildren(...registro.slice(0, 60).map((t) => {
    const li = document.createElement('li');
    li.textContent = t;
    return li;
  }));
}

function avisar(texto) {
  const p = $('aviso');
  p.textContent = texto;
  p.hidden = !texto;
}

// ---------- contas ----------

function duracao(ms) {
  const min = Math.floor((Number(ms) || 0) / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}

function classeDoStatus(status) {
  if (status === 'online') return 'online';
  if (FALHAS.has(status)) return 'falha';
  return 'atencao';
}

function botao(texto, aoTocar, { desligado = false } = {}) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = texto;
  b.disabled = desligado;
  b.addEventListener('click', aoTocar);
  return b;
}

function desenharContas() {
  if (!hub) return;
  const contas = hub.estadoParaPainel().contas;
  $('contagem').textContent = `${contas.length} de ${LIMITE}`;
  $('sem-contas').hidden = contas.length > 0;
  $('adicionar').disabled = contas.length >= LIMITE;
  $('contas').replaceChildren(...contas.map((c) => {
    const li = document.createElement('li');
    const topo = document.createElement('div');
    topo.className = 'conta-topo';
    const nick = document.createElement('span');
    nick.className = 'conta-nick';
    nick.textContent = c.nick;
    const status = document.createElement('span');
    status.className = `conta-status ${classeDoStatus(c.status)}`;
    status.textContent = c.rotulo;
    topo.append(nick, status);
    const detalhe = document.createElement('p');
    detalhe.className = 'conta-detalhe';
    const partes = [`online ${duracao(c.msOnline)}`, `${c.quedas} queda${c.quedas === 1 ? '' : 's'}`];
    if (c.nivel != null) partes.unshift(`nível ${c.nivel}`);
    if (c.motivo && c.status !== 'online') partes.push(c.motivo);
    detalhe.textContent = partes.join(' · ');
    const botoes = document.createElement('div');
    botoes.className = 'botoes';
    const ligada = LIGADAS.has(c.status);
    botoes.append(
      ligada ? botao('Pausar', () => pausar(c.nick)) : botao('Conectar', () => retomar(c.nick), { desligado: ['banida', 'excluida', 'rede-banida', 'bloqueada'].includes(c.status) }),
      botao('Remover', () => remover(c.nick)),
    );
    li.append(topo, detalhe, botoes);
    return li;
  }));
}

// O serviço em primeiro plano fica ligado enquanto houver conta ligada; a notificação mostra quantas estão online.
async function atualizarServico() {
  if (!hub) return;
  const contas = hub.estadoParaPainel().contas;
  const ligadas = contas.filter((c) => LIGADAS.has(c.status));
  const online = contas.filter((c) => c.status === 'online').length;
  const texto = ligadas.length ? `${online} de ${contas.length} conta${contas.length === 1 ? '' : 's'} online` : null;
  if (texto === textoDoServico) return;
  textoDoServico = texto;
  try {
    await android.servico(!!texto, texto ?? '');
  } catch (erro) {
    anotar(`Serviço em primeiro plano: ${erro.message}`);
  }
}

async function pausar(nick) {
  hub.acaoConta(nick, 'pausar');
  anotar(`${nick}: pausada por você`);
  desenharContas();
  await atualizarServico();
}

async function retomar(nick) {
  // Liga o serviço antes de conectar: com o app na frente o Android deixa.
  textoDoServico = null;
  await android.servico(true, 'Conectando…').catch(() => {});
  if (!hub.acaoConta(nick, 'retomar')) anotar(`${nick}: não dá para reconectar nesta situação`);
  desenharContas();
}

async function remover(nick) {
  if (!confirm(`Tirar ${nick} do app? A conta no jogo não muda; para voltar, é só entrar de novo.`)) return;
  hub.remover(nick);
  dados.delete(nick);
  await cofre.apagarConta(nick).catch((erro) => anotar(`Cofre: ${erro.message}`));
  anotar(`${nick}: removida do app`);
  desenharContas();
  await atualizarServico();
}

async function adicionar() {
  avisar('');
  let s;
  try {
    s = await android.entrar();
  } catch (erro) {
    anotar(`Entrar: ${erro.message}`);
    return;
  }
  const outras = [...hub.sessoes.keys()].filter((n) => n !== s.nick);
  const conferencia = hub.guardiao.conferirContas(outras.map((nick) => ({ nick })).concat([{ nick: s.nick }]));
  if (!conferencia.ok) {
    avisar(/repetida/.test(conferencia.motivo) ? 'Essa conta já está no app (com outra grafia do nome).' : `Os Termos do PokeIdle permitem até 4 contas por pessoa; o app já tem ${outras.length}.`);
    anotar(`Entrar: ${s.nick} recusada (${conferencia.motivo})`);
    return;
  }
  const conta = { nick: s.nick, token: s.token, dispositivo: s.dispositivo, desde: dados.get(s.nick)?.desde ?? Date.now() };
  try {
    await cofre.guardarConta(conta);
  } catch (erro) {
    avisar(`Não deu para guardar a conta no cofre do aparelho: ${erro.message}`);
    return;
  }
  dados.set(conta.nick, conta);
  textoDoServico = null;
  await android.servico(true, 'Conectando…').catch(() => {});
  hub.adicionar(conta);
  anotar(`${conta.nick}: entrou no app (${hub.sessoes.size} de ${LIMITE})`);
  desenharContas();
}

// ---------- tela apagada ----------

function itemDeAjuste(texto, feito, rotuloBotao, acao) {
  const li = document.createElement('li');
  const span = document.createElement('span');
  span.textContent = texto;
  li.append(span);
  if (rotuloBotao === null) {
    // Só uma dica: não há como o app conferir.
  } else if (feito) {
    const ok = document.createElement('span');
    ok.className = 'feito';
    ok.textContent = '✓ feito';
    li.append(ok);
  } else {
    li.append(botao(rotuloBotao, async () => { await acao(); setTimeout(desenharAjustes, 1500); }));
  }
  return li;
}

async function desenharAjustes() {
  let b;
  try { b = await android.bateria(); } catch { return; }
  const xiaomi = /xiaomi|redmi|poco/i.test(`${b.fabricante} ${b.modelo}`);
  const itens = [
    itemDeAjuste('Notificações liberadas (a notificação fixa mostra as contas online)', b.notificacoes, 'Liberar', () => android.pedirNotificacoes()),
    itemDeAjuste('Bateria sem restrição para o PokeHubIdle', b.semOtimizacao, 'Ajustar', () => android.pedirSemOtimizacao()),
  ];
  if (xiaomi) {
    itens.push(
      itemDeAjuste('Xiaomi: início automático ligado', false, 'Abrir', () => android.abrirInicioAutomatico()),
      itemDeAjuste('Xiaomi: Economia de bateria em "Sem restrições" (em Ajustes do app > Bateria)', false, 'Abrir', () => android.abrirAjustesDoApp()),
      itemDeAjuste('Xiaomi: trave o app nos recentes (segure o cartão do app e toque no cadeado)', false, null, null),
    );
  }
  $('ajustes').replaceChildren(...itens);
  $('versao').textContent = `Versão ${VERSAO} · ${b.fabricante} ${b.modelo} · Android ${b.android}`;
}

// ---------- início ----------

async function iniciar() {
  $('versao').textContent = `Versão ${VERSAO}`;
  if (!noAndroid()) {
    avisar('Abra pelo app instalado no Android.');
    $('adicionar').disabled = true;
    return;
  }
  registrarConexao();
  const config = montarConfig({ userAgent: await android.userAgent(), tempos: { ping: 0 } });
  hub = new Hub({ config });
  hub.on('log', anotar);
  hub.on('status', () => { desenharContas(); atualizarServico(); });
  hub.on('token', async ({ nick, token }) => {
    const c = dados.get(nick);
    if (!c || !token) return;
    const nova = { ...c, token };
    dados.set(nick, nova);
    await cofre.guardarConta(nova).catch((erro) => anotar(`Cofre: ${erro.message}`));
    anotar(`${nick}: sessão renovada e guardada no cofre`);
  });
  $('adicionar').addEventListener('click', adicionar);

  const contas = await cofre.contas();
  for (const c of contas) dados.set(c.nick, c);
  try {
    hub.carregar(contas);
  } catch (erro) {
    avisar(erro.message);
  }
  if (hub.sessoes.size) {
    await android.servico(true, 'Conectando…').catch(() => {});
    hub.iniciar();
    anotar(`Conectando ${hub.sessoes.size} conta${hub.sessoes.size === 1 ? '' : 's'}`);
  }
  desenharContas();
  await desenharAjustes();
  setInterval(desenharContas, 5000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    desenharContas();
    desenharAjustes();
  });
}

iniciar().catch((erro) => avisar(`Erro ao abrir: ${erro.message}`));
