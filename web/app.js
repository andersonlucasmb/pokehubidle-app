/* global document, confirm, FileReader */
// Etapa 3: as telas do app. Contas (cartões, trocar hunt, ver o jogo), Onde caçar, Ajustes
// (reabastecer, avisos, tela apagada, backup) e Registro. O trabalho fica em nucleo/app/controle.js.

import { VERSAO } from './versao.js';
import { montarConfig } from './nucleo/config-padrao.js';
import { Controle, ROTULOS_AVISO, TIPOS_DO_APP, TIPOS_GALERIA } from './nucleo/app/controle.js';
import { Medidor } from './nucleo/app/medidor.js';
import { NOVIDADES_APP, PAGINA_VERSOES, ULTIMA_VERSAO, haVersaoNova, lerUltimaVersao, novidadesDoApp } from './nucleo/app/versoes.js';
import { montarRelatorio } from './nucleo/relatorio-erro.js';
import { android, aoMudarRede, armazem, buscar, cofre, livesNativas, noAndroid, registrarConexao } from './adaptadores/android/plataforma.js';

const $ = (id) => document.getElementById(id);
// Texto que não passa pela página (confirmações e notificações do celular): traduz aqui.
const tr = (t) => globalThis.I18N?.t?.(t) ?? t;
const confirmar = (t) => confirm(tr(t));
const LIMITE = 4;
const LIGADAS = new Set(['online', 'conectando', 'reconectando']);
const FALHAS = new Set(['bloqueada', 'rede-banida', 'rede-cheia', 'sessao-invalida', 'banida', 'excluida', 'sem-nick']);
const SEM_RETOMAR = ['banida', 'excluida', 'rede-banida', 'bloqueada'];

let ctl = null;
let medidor = null;
const dados = new Map(); // nick -> { nick, token, dispositivo, desde } (só em memória e no cofre)
const registro = [];
let textoDoServico = null;
let abaAtual = 'contas';
let ordemCacar = 'xp';
let noJogo = null; // nick com a tela do jogo aberta

// ---------- formatação ----------

const inteiro = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : Math.round(Number(v)).toLocaleString('pt-BR'));
function curto(v) {
  const x = Number(v);
  if (!Number.isFinite(x)) return '—';
  const a = Math.abs(x);
  if (a >= 1e9) return `${(x / 1e9).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} bi`;
  if (a >= 1e6) return `${(x / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi`;
  if (a >= 1e4) return `${(x / 1e3).toLocaleString('pt-BR', { maximumFractionDigits: 0 })} mil`;
  return inteiro(x);
}
const lerNumero = (t) => Number(String(t ?? '').replace(/\D/g, '')) || 0;
function duracao(ms) {
  const min = Math.floor((Number(ms) || 0) / 60_000);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`;
}
function horasRestantes(h) {
  if (h == null) return '';
  if (h < 1) return ` (~${Math.max(1, Math.round(h * 60))} min)`;
  return h > 99 ? ' (99+ h)' : ` (~${Math.round(h)} h)`;
}
const hora = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

function el(tag, props = {}, ...filhos) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k === 'texto') e.textContent = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...filhos.flat().filter((f) => f != null && f !== false));
  return e;
}
// Nome que vem do jogo ou do usuário (conta, pokémon, item, hunt, canal): não passa pela tradução.
const fixo = (t) => el('span', { translate: 'no', texto: t });
// Junta pedaços com " · " entre eles, cada um no seu nó (a tradução é por nó de texto).
const comPontos = (pedacos) => pedacos.filter((x) => x != null && x !== '').flatMap((x, i) => (i ? [' · ', x] : [x]));
const botao = (texto, aoTocar, props = {}) => el('button', { type: 'button', onclick: aoTocar, ...props, texto });

// ---------- registro e avisos na tela ----------

function anotar(texto) {
  registro.unshift(`${hora()} ${texto}`);
  if (registro.length > 200) registro.length = 200;
  if (abaAtual === 'ajustes' && $('bloco-registro').open) desenharRegistro();
}
function desenharRegistro() {
  $('registro').replaceChildren(...registro.slice(0, 120).map((t) => el('li', { texto: t })));
}
let avisoTimer = null;
function avisar(texto, ms = 0) {
  const p = $('aviso');
  p.textContent = texto ?? '';
  p.hidden = !texto;
  clearTimeout(avisoTimer);
  if (texto && ms) avisoTimer = setTimeout(() => { p.hidden = true; }, ms);
}

// ---------- abas ----------

function mostrarAba(nome) {
  abaAtual = nome;
  for (const b of document.querySelectorAll('.abas button')) {
    if (b.dataset.aba === nome) b.setAttribute('aria-current', 'page');
    else b.removeAttribute('aria-current');
  }
  for (const s of document.querySelectorAll('.aba')) s.hidden = s.id !== `aba-${nome}`;
  if (!ctl) return;
  if (nome === 'contas') desenharContas();
  if (nome === 'cacar') prepararCacar();
  if (nome === 'jogo') desenharJogo();
  if (nome === 'mercado') desenharMercado();
  if (nome === 'ajustes') { desenharMedicao(); desenharReab(); desenharAvisos(); desenharAjustes(); desenharRegistro(); }
}

// ---------- contas ----------

function classeDoStatus(status) {
  if (status === 'online') return 'online';
  if (FALHAS.has(status)) return 'falha';
  return 'atencao';
}

// Precisa de você: caiu, está tentando voltar, foi aberta em outro lugar ou o jogo recusou.
// Conectando (normal ao abrir) e pausada por você não pedem nada.
const CALMAS = new Set(['online', 'conectando', 'pausada']);
const precisaDeVoce = (c) => !CALMAS.has(c.status) && noJogo !== c.nick;

// Visor creme com números na letra pixelada (o mesmo do hub).
const visor = (itens, classe = '') => el('dl', { class: `visor ${classe}`.trim() },
  ...itens.map(([rotulo, valor, tom]) => el('div', {}, el('dt', { texto: rotulo }), el('dd', { class: tom ?? null, texto: valor }))));

const chip = (classe, ...filhos) => el('span', { class: `chip ${classe ?? ''}`.trim() }, ...filhos);

function cartaoDeAlerta(c) {
  const motivo = [c.rotulo, c.motivo && c.motivo !== c.rotulo ? c.motivo : null];
  return el('li', { class: 'alerta', 'data-nick': c.nick },
    el('div', { class: 'alerta-texto' },
      el('h3', { class: 'conta-nick', translate: 'no', texto: c.nick }),
      el('p', {}, ...comPontos(motivo))),
    SEM_RETOMAR.includes(c.status) ? botao('Remover', () => remover(c.nick), { class: 'discreto-btn' })
      : LIGADAS.has(c.status) ? botao('Pausar', () => pausar(c.nick))
        : botao('Conectar', () => retomar(c.nick), { class: 'ambar' }),
  );
}

function cartaoDaConta(c) {
  const ligada = LIGADAS.has(c.status);
  const r = c.ritmo;
  const e = c.estoque;
  const pct = Number.isFinite(c.nivelPct) ? Math.round(c.nivelPct * 100) : null;
  const pouco = (x) => (x?.horasRestantes != null && x.horasRestantes < 0.5 ? 'alerta' : null);
  const nivel = [
    c.nivel != null ? el('span', {}, 'Treinador ', el('strong', { texto: inteiro(c.nivel) })) : null,
    c.ativo ? el('span', {}, ' · ', c.ativo.nome ? fixo(c.ativo.nome) : 'Pokémon', c.ativo.shiny ? ' ✦ ' : ' ', el('strong', { texto: c.ativo.nivel != null ? `nv ${inteiro(c.ativo.nivel)}` : '' })) : null,
  ];
  const onde = c.noCentro ? ['No Centro Pokémon'] : c.hunt ? ['Hunt: ', fixo(c.hunt.nome)] : null;
  const detalhes = [c.status === 'online' ? `online ${duracao(c.msOnline)}` : null, c.quedas ? `${c.quedas} queda${c.quedas === 1 ? '' : 's'}` : null];
  const chips = [];
  if (e?.temEstoque) {
    chips.push(chip(pouco(e.pocoes), e.pocaoNome ? fixo(e.pocaoNome) : 'Poções', ' ', el('b', { texto: inteiro(e.pocoes?.qtd) }), horasRestantes(e.pocoes?.horasRestantes)));
    chips.push(chip(pouco(e.bolas), e.bolaNome ? fixo(e.bolaNome) : 'Bolas', ' ', el('b', { texto: inteiro(e.bolas?.qtd) }), horasRestantes(e.bolas?.horasRestantes)));
    chips.push(chip(null, 'Revives', ' ', el('b', { texto: inteiro(e.revives?.qtd) })));
  }
  for (const x of c.relogios?.slice(0, 3) ?? []) chips.push(chip(x.pronto || x.livre ? 'pronto' : null, ...textoDoRelogio(x)));
  if (c.reabLigado) chips.push(chip('discreto', 'reabastecer ligado'));
  const status = noJogo === c.nick ? 'tela do jogo aberta' : c.rotulo;
  return el('li', { 'data-nick': c.nick, class: 'cartao' },
    el('div', { class: 'conta-topo' },
      el('h3', { class: 'conta-nick', translate: 'no', texto: c.nick }),
      c.nick === principal() ? el('span', { class: 'selo', texto: 'principal' }) : null,
      el('span', { class: `conta-status ${classeDoStatus(c.status)}` }, el('i', { 'aria-hidden': 'true' }), status)),
    c.nivel != null ? el('p', { class: 'conta-linha' }, ...nivel) : null,
    pct != null ? el('div', { class: 'barra', title: `${pct}% do nível` }, el('span', { 'data-pct': pct })) : null,
    onde || c.semAbatesMin >= 10 ? el('p', { class: 'conta-linha' }, ...(onde ?? []), ...(c.semAbatesMin >= 10 ? [' · ', el('span', { class: 'texto-alerta', texto: `sem abates há ${c.semAbatesMin} min` })] : [])) : null,
    c.status === 'online' || r ? visor([['XP/h', r ? curto(r.xpTreinadorH) : '—'], ['Ouro/h', r ? curto(r.ouroH) : '—', 'ganho'], ['Ouro', curto(c.ouro)]], 'mini') : null,
    chips.length ? el('p', { class: 'chips' }, ...chips) : null,
    c.huntMelhor ? el('p', { class: 'dica' },
      el('span', {}, 'Hunt melhor:', ' ', fixo(c.huntMelhor.nome), ' ', el('b', { class: 'ganho', texto: `+${c.huntMelhor.ganho}% XP/h` })),
      botao('Ver', () => abrirTrocaDeHunt(c.nick), { class: 'pequeno' })) : null,
    detalhes.some(Boolean) ? el('p', { class: 'conta-linha discreto' }, ...comPontos(detalhes)) : null,
    el('div', { class: 'botoes tres' },
      botao('Trocar hunt', () => abrirTrocaDeHunt(c.nick), { class: 'principal', disabled: c.status !== 'online' }),
      botao('Ver o jogo', () => verJogo(c.nick), { disabled: !!noJogo || SEM_RETOMAR.includes(c.status) }),
      ligada ? botao('Pausar', () => pausar(c.nick)) : botao('Conectar', () => retomar(c.nick), { disabled: SEM_RETOMAR.includes(c.status) || noJogo === c.nick })),
    el('div', { class: 'botoes fim' }, botao('Detalhes da conta', () => abrirDetalhes(c.nick), { class: 'discreto-btn' }), botao('Remover', () => remover(c.nick), { class: 'discreto-btn' })),
  );
}

function desenharContas() {
  if (!ctl) return;
  const cartoes = ctl.cartoes();
  $('contagem').textContent = `${cartoes.length} de ${LIMITE}`;
  $('sem-contas').hidden = cartoes.length > 0;
  $('adicionar').disabled = cartoes.length >= LIMITE;
  const online = cartoes.filter((c) => c.status === 'online').length;
  const ouroH = cartoes.reduce((s, c) => s + (c.ritmo?.ouroH ?? 0), 0);
  const alertas = cartoes.filter(precisaDeVoce);
  $('resumo-topo').replaceChildren(...(cartoes.length ? [`${online} de ${cartoes.length} online`] : ['Nenhuma conta']));
  if (abaAtual !== 'contas') return;
  $('contas-visor').hidden = !cartoes.length;
  $('contas-visor').replaceChildren(...visor([
    ['Online', `${online}/${cartoes.length}`],
    ['Ouro/h somado', ouroH ? curto(ouroH) : '—', 'ganho'],
    ['Precisa de você', String(alertas.length), alertas.length ? 'perda' : null],
  ]).childNodes);
  $('contas-atencao').replaceChildren(...alertas.map(cartaoDeAlerta));
  // ordem: online primeiro, depois as outras calmas (conectando, pausadas)
  const calmas = cartoes.filter((c) => !precisaDeVoce(c)).sort((a, b) => (b.status === 'online') - (a.status === 'online'));
  $('contas').replaceChildren(...calmas.map(cartaoDaConta));
  // A CSP não deixa style= no HTML: a largura da barra vai pelo CSSOM.
  for (const x of document.querySelectorAll('.barra span[data-pct]')) x.style.width = `${x.dataset.pct}%`;
}

async function atualizarServico() {
  if (!ctl) return;
  const contas = ctl.cartoes();
  const ligadas = contas.filter((c) => LIGADAS.has(c.status));
  const online = contas.filter((c) => c.status === 'online').length;
  const texto = ligadas.length || noJogo ? tr(`${online} de ${contas.length} conta${contas.length === 1 ? '' : 's'} online`) : null;
  if (texto === textoDoServico) return;
  textoDoServico = texto;
  try { await android.servico(!!texto, texto ?? ''); } catch (erro) { anotar(`Serviço em primeiro plano: ${erro.message}`); }
}

async function ligarServico() {
  textoDoServico = null;
  await android.servico(true, tr('Conectando…')).catch(() => {});
}

async function pausar(nick) {
  ctl.pausar(nick);
  anotar(`${nick}: pausada por você`);
  desenharContas();
  await atualizarServico();
}

async function retomar(nick) {
  await ligarServico();
  if (!ctl.retomar(nick)) anotar(`${nick}: não dá para reconectar nesta situação`);
  desenharContas();
}

async function remover(nick) {
  if (!confirmar(`Tirar ${nick} do app? A conta no jogo não muda; para voltar, é só entrar de novo.`)) return;
  ctl.remover(nick);
  dados.delete(nick);
  await cofre.apagarConta(nick).catch((erro) => anotar(`Cofre: ${erro.message}`));
  anotar(`${nick}: removida do app`);
  desenharContas();
  await atualizarServico();
}

async function adicionar() {
  avisar('');
  let s;
  try { s = await android.entrar(); } catch (erro) { anotar(`Entrar: ${erro.message}`); return; }
  const conferencia = ctl.conferirNovaConta(s.nick);
  if (!conferencia.ok) {
    const outras = [...ctl.hub.sessoes.keys()].filter((n) => n !== s.nick).length;
    avisar(/repetida/.test(conferencia.motivo) ? 'Essa conta já está no app (com outra grafia do nome).' : `Os Termos do PokeIdle permitem até 4 contas por pessoa; o app já tem ${outras}.`);
    anotar(`Entrar: ${s.nick} recusada (${conferencia.motivo})`);
    return;
  }
  const conta = { nick: s.nick, token: s.token, dispositivo: s.dispositivo, desde: dados.get(s.nick)?.desde ?? Date.now() };
  try { await cofre.guardarConta(conta); } catch (erro) { avisar(`Não deu para guardar a conta no cofre do aparelho: ${erro.message}`); return; }
  dados.set(conta.nick, conta);
  await ligarServico();
  ctl.adicionar(conta);
  anotar(`${conta.nick}: entrou no app (${ctl.hub.sessoes.size} de ${LIMITE})`);
  desenharContas();
}

// A conta principal (a primeira que entrou) é a única que pode vincular Twitch/Kick no jogo.
const principal = () => [...dados.values()].sort((a, b) => (a.desde ?? 0) - (b.desde ?? 0))[0]?.nick ?? null;

async function verJogo(nick) {
  const c = dados.get(nick);
  const s = ctl.hub.sessoes.get(nick);
  if (!c || !s || noJogo) return;
  noJogo = nick;
  // O jogo aceita uma conexão por conta: a leve pausa enquanto a tela do jogo está aberta.
  s.pausar('tela do jogo aberta no app');
  anotar(`${nick}: tela do jogo aberta (conexão leve pausada)`);
  desenharContas();
  let r = {};
  try {
    r = await android.verJogo({ nick, token: s.token || c.token, dispositivo: c.dispositivo, podeVincular: nick === principal() });
  } catch (erro) {
    anotar(`${nick}: a tela do jogo não abriu (${erro.message})`);
  }
  if (r?.token && r.token !== s.token) {
    s.token = r.token;
    const nova = { ...c, token: r.token };
    dados.set(nick, nova);
    await cofre.guardarConta(nova).catch((erro) => anotar(`Cofre: ${erro.message}`));
    anotar(`${nick}: sessão renovada na tela do jogo e guardada no cofre`);
  }
  noJogo = null;
  await ligarServico();
  // Um respiro para o jogo soltar a conexão da tela antes da leve voltar.
  setTimeout(() => { ctl.retomar(nick); desenharContas(); }, 1500);
  anotar(`${nick}: tela do jogo fechada; a conexão leve volta em instantes`);
  desenharContas();
}

// ---------- relógios, passe, torre, guerra, voto e galeria ----------

function falta(ms) {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  return h < 48 ? `${h} h ${String(min % 60).padStart(2, '0')}` : `${Math.round(h / 24)} dias`;
}

// Em pedaços, cada um no seu nó de texto, para a tradução achar cada frase.
function textoDoRelogio(r) {
  if (r.pronto) return [r.nome, ': ', 'pronto'];
  if (r.livre) return r.grupo ? [r.grupo, ': ', r.nome] : [r.nome];
  return r.ate ? [r.nome, ' em ', falta(r.ate - Date.now())] : [r.nome];
}

function desenharJogo() {
  if (!ctl) return;
  $('passe-auto').checked = ctl.prefs.passe?.ligado === true;
  $('chocadeira-auto').checked = ctl.prefs.chocadeira?.ligado !== false;
  $('jogo-contas').replaceChildren(...ctl.quadroDoJogo().map((q) => {
    const linhas = [];
    if (!q.temEstado) linhas.push(el('p', { class: 'jogo-linha discreto', texto: 'Esperando a conta conectar.' }));
    const p = q.passe;
    if (p) {
      const premio = p.hoje?.free?.length ? [' · ', 'hoje:', ' ', fixo(p.hoje.free.join(', '))] : [];
      linhas.push(el('p', { class: `jogo-linha${!p.jaPegouHoje && p.nivelOk !== false ? ' atencao' : ''}` }, el('strong', { texto: 'Passe: ' }),
        ...(p.nivelOk === false ? ['libera no nível 10'] : [`Dia ${p.degrau}`, ' ', p.jaPegouHoje ? 'resgatado' : 'para resgatar', ...premio, ...(p.premium ? [' · ', 'Premium ativo'] : [])])));
    }
    if (q.torre) linhas.push(el('p', { class: 'jogo-linha' }, el('strong', { texto: 'Torre: ' }), ...comPontos([q.torre.nome.replace(/^Torre: /, ''), q.torre.detalhe])));
    if (q.temGuild && q.guerra) {
      const g = q.guerra;
      const partes = [g.inscrita ? 'inscrita' : 'não inscrita', g.posicao ? `posição ${g.posicao}` : null, g.proximaEm ? `próxima em ${falta(g.proximaEm - Date.now())}` : null];
      linhas.push(el('p', { class: 'jogo-linha' }, el('strong', { texto: 'Guerra de Guilds: ' }), ...comPontos(partes)));
    }
    const v = q.voto;
    if (v && v.estado !== 'lendo' && v.estado !== 'desligado') {
      linhas.push(el('p', { class: `jogo-linha${v.estado === 'pronto' ? ' atencao' : ''}` }, el('strong', { texto: 'Voto do IdleHub: ' }), ...(v.estado === 'pronto' ? ['liberado (vote pelo navegador)'] : ['de novo em', ' ', falta(v.faltaMs)])));
    }
    if (q.termosPendentes) linhas.push(el('p', { class: 'jogo-linha atencao', texto: 'Termos de Uso novos: aceite em Ver o jogo.' }));
    if (q.relogios.length) linhas.push(el('p', { class: 'relogios' }, ...q.relogios.slice(0, 6).map((r) => el('span', { class: r.pronto || r.livre ? 'pronto' : null }, ...textoDoRelogio(r)))));
    return el('li', {}, el('div', { class: 'conta-topo' }, el('span', { class: 'conta-nick', translate: 'no', texto: q.nick }), el('span', { class: `conta-status ${q.online ? 'online' : 'atencao'}`, texto: q.online ? 'online' : 'fora' })), ...linhas);
  }));
  desenharLives();
  desenharGaleria();
}

function desenharLives() {
  const r = ctl.lives.resumo();
  $('lives-ligado').checked = r.ligado;
  $('lives-bau').checked = r.pegarBau;
  const nomes = { twitch: 'Twitch', kick: 'Kick' };
  $('lives-lugares').replaceChildren(...r.lugares.map((l) => {
    const n = l.indice % 2 + 1;
    const opcoes = [['auto', 'Automático'], ['off', 'Desligado'], ...r.aoVivo[l.plataforma].map((o) => [o.canal, o.nome ? `${o.nome} (${o.canal})` : o.canal])];
    if (!opcoes.some(([v]) => v === l.canal)) opcoes.push([l.canal, `${l.canal} (fora do ar)`]);
    const sel = el('select', { onchange: async (ev) => { await ctl.lives.mudar({ lugar: l.indice, canal: ev.target.value }); desenharLives(); } }, ...opcoes.map(([v, t]) => el('option', { value: v, texto: t })));
    sel.value = l.canal;
    const qual = el('select', { onchange: async (ev) => { await ctl.lives.mudar({ lugar: l.indice, qualidade: ev.target.value }); desenharLives(); } }, ...['160p', '360p', '480p'].map((q) => el('option', { value: q, texto: q })));
    qual.value = l.qualidade;
    const situacao = [!r.ligado ? 'desligado' : l.canal === 'off' ? 'lugar desligado'
      : l.espera ? [fixo(l.espera.canal), ' ', 'abre em instantes']
        : l.problema ? l.problema
          : comPontos([l.saldo != null ? `saldo ${inteiro(l.saldo)}` : null, l.ganho ? `+${inteiro(l.ganho)} nesta abertura` : null, l.baus ? `${l.baus} baú${l.baus === 1 ? '' : 's'}` : null])].flat();
    if (!situacao.length) situacao.push('sem live oficial livre agora');
    return el('li', {},
      el('div', { class: 'regra-topo' }, el('strong', { translate: 'no', texto: `${nomes[l.plataforma]} ${n}` }), el('span', { class: 'discreto' }, ...(l.tocando ? ['tocando', ' ', fixo(l.tocando)] : []))),
      el('div', { class: 'regra-campos' }, el('label', {}, 'Live', sel), el('label', {}, 'Qualidade', qual)),
      el('p', { class: 'discreto' }, ...situacao),
    );
  }));
}

function desenharGaleria() {
  const selC = $('galeria-conta');
  const selT = $('galeria-tipo');
  const nicks = [...ctl.hub.sessoes.keys()];
  const c0 = selC.value;
  const t0 = selT.value;
  selC.replaceChildren(el('option', { value: '', texto: 'Todas' }), ...nicks.map((n) => el('option', { value: n, texto: n })));
  selT.replaceChildren(el('option', { value: '', texto: 'Tudo' }), ...Object.entries(TIPOS_GALERIA).map(([k, v]) => el('option', { value: k, texto: v })));
  selC.value = nicks.includes(c0) ? c0 : '';
  selT.value = TIPOS_GALERIA[t0] ? t0 : '';
  const r = ctl.listaDaGaleria({ nick: selC.value || null, tipo: selT.value || null });
  $('galeria-contagem').replaceChildren(...comPontos(Object.entries(TIPOS_GALERIA).map(([k, v]) => el('span', {}, v, `: ${inteiro(r.contagem[k])}`))));
  $('galeria-lista').replaceChildren(...(r.itens.length ? r.itens.slice(0, 100).map((x) => el('li', {},
    new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), ' · ', fixo(x.nick), ' · ',
    ...(x.tipo === 'drop'
      ? [x.qtd > 1 ? `${x.qtd}× ` : '', fixo(x.nome), ...(x.de ? [' ', 'de', ' ', fixo(x.de)] : [])]
      : [fixo(x.nome), x.nivel ? ` nv ${x.nivel}` : '', x.tipo === 'ovo' ? ' (ovo)' : '']),
    ...(x.hunt ? [' · ', fixo(x.hunt)] : []),
  )) : [el('li', { class: 'discreto', texto: 'Nada ainda. Os shiny e drops raros aparecem aqui quando acontecem.' })]));
}

// ---------- mercado, compras, loja, finanças e precificar ----------

const preencherContas = (sel, { todas = false } = {}) => {
  const nicks = [...ctl.hub.sessoes.keys()];
  const antes = sel.value;
  sel.replaceChildren(...(todas ? [el('option', { value: '', texto: 'Todas' })] : []), ...nicks.map((n) => el('option', { value: n, texto: n })));
  if (nicks.includes(antes) || (todas && antes === '')) sel.value = antes;
};
const moedaTexto = (m) => (m === 'orb' ? 'gemas' : 'de ouro');
const itemPeloNome = (texto) => {
  const t = String(texto ?? '').trim().toLowerCase();
  if (!t) return null;
  const cat = ctl.mercado.estado().catalogo;
  return cat.find((x) => x.nome.toLowerCase() === t) ?? cat.find((x) => x.nome.toLowerCase().includes(t)) ?? null;
};
let cotacaoAtual = null;

function desenharMercado() {
  const e = ctl.mercado.estado();
  $('mercado-ativo').checked = e.config.ativo;
  $('mercado-cada').value = String(e.config.aCadaMin);
  const hm = e.lidoEm ? new Date(e.lidoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—';
  $('mercado-visor').replaceChildren(...visor([['Preços lidos às', hm], ['Abaixo da média', e.lidoEm ? `${e.avaliados.length} oferta${e.avaliados.length === 1 ? '' : 's'}` : '—', e.avaliados.length ? 'ganho' : null]]).childNodes);
  $('mercado-lido').textContent = e.lidoEm ? `Preços lidos às ${new Date(e.lidoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })} (${new Date(e.lidoEm).toLocaleDateString('pt-BR')}).` : 'Os preços ainda não foram lidos.';
  $('mercado-catalogo').replaceChildren(...e.catalogo.map((x) => el('option', { value: x.nome })));
  $('mercado-observados').replaceChildren(...(e.observados.length ? e.observados.map((o) => {
    const l = o.linha;
    const precos = l ? [`ouro ${l.minGold != null ? inteiro(l.minGold) : '—'}`, `gemas ${l.minOrb != null ? inteiro(l.minOrb) : '—'}`, `${inteiro(l.anuncios)} anúncios`] : ['sem leitura ainda'];
    const alvos = [o.alvoGold != null ? `ouro até ${inteiro(o.alvoGold)}` : null, o.alvoOrb != null ? `gemas até ${inteiro(o.alvoOrb)}` : null].filter(Boolean);
    return el('li', {},
      el('div', { class: 'obs-topo' }, el('strong', { translate: 'no', texto: o.nome }), botao('Tirar', () => tirarObservado(o.itemId), { class: 'discreto-btn' })),
      el('p', { class: `obs-preco${o.abaixo ? ' abaixo' : ''}` }, ...comPontos([...precos, alvos.length ? 'aviso:' : null]), ...(alvos.length ? [' ', ...comPontos(alvos)] : []), ...(o.abaixo ? [' · ', 'abaixo do seu alvo'] : [])),
      el('div', { class: 'botoes' }, botao('Comprar', () => prepararCompra(o.nome))),
    );
  }) : [el('li', { class: 'discreto', texto: 'Nenhum item observado.' })]));
  $('mercado-ofertas').replaceChildren(...(e.avaliados.length ? e.avaliados.slice(0, 10).map((o) => el('li', { class: 'oferta' },
    el('div', { class: 'oferta-texto' },
      el('div', { class: 'oferta-topo' }, el('b', { translate: 'no', texto: o.nome }), o.veredito ? el('span', { class: `veredito v-${o.veredito.id}`, texto: o.veredito.nome }) : null),
      el('p', {}, ...comPontos([`${inteiro(o.min)} ${o.nomeMoeda}`, `média ${inteiro(o.media)}`, o.lucroUn > 0 ? el('span', { class: 'ganho' }, `revenda +${inteiro(o.lucroUn)}/un`) : null]))),
    botao('Comprar', () => prepararCompra(o.nome, o.moeda), { class: 'principal' }),
  )) : [el('li', { class: 'discreto', texto: e.lidoEm ? 'Nenhuma oferta abaixo da média agora.' : 'Leia os preços para ver as ofertas.' })]));
  for (const sel of ['compra-conta', 'loja-conta', 'fin-conta']) preencherContas($(sel), { todas: sel === 'fin-conta' });
  $('compra-gemas').checked = e.gemas;
  $('compra-moeda').querySelector('option[value="orb"]').disabled = !e.gemas;
  desenharCompras();
  desenharLoja();
  desenharFinancas();
}

async function salvarMonitor() {
  const e = ctl.mercado.estado();
  await ctl.mercado.salvarConfig({ ...e.config, ativo: $('mercado-ativo').checked, aCadaMin: lerNumero($('mercado-cada').value) || 10 });
  desenharMercado();
}

async function observar() {
  const item = itemPeloNome($('mercado-busca').value);
  if (!item) { avisar('Item não encontrado no catálogo (as contas precisam ter conectado).', 5000); return; }
  const e = ctl.mercado.estado();
  const ouro = $('mercado-alvo-ouro').value.trim();
  const gemas = $('mercado-alvo-gemas').value.trim();
  await ctl.mercado.salvarConfig({ ...e.config, observados: [...e.config.observados, { itemId: item.itemId, nome: item.nome, alvoGold: ouro ? lerNumero(ouro) : null, alvoOrb: gemas ? lerNumero(gemas) : null }] });
  $('mercado-busca').value = '';
  $('mercado-alvo-ouro').value = '';
  $('mercado-alvo-gemas').value = '';
  desenharMercado();
}

async function tirarObservado(itemId) {
  const e = ctl.mercado.estado();
  await ctl.mercado.salvarConfig({ ...e.config, observados: e.config.observados.filter((o) => o.itemId !== itemId) });
  desenharMercado();
}

function prepararCompra(nome, moeda = 'gold') {
  $('bloco-comprar').open = true;
  $('compra-item').value = nome;
  if (moeda === 'orb' && ctl.mercado.gemas) $('compra-moeda').value = 'orb';
  else $('compra-moeda').value = 'gold';
  cotacaoAtual = null;
  $('compra-confirmar').hidden = true;
  $('compra-cotacao').textContent = 'Escolha a quantidade e toque em Ver o preço.';
  $('bloco-comprar').scrollIntoView({ behavior: 'smooth' });
}

async function cotar() {
  const nick = $('compra-conta').value;
  const item = itemPeloNome($('compra-item').value);
  if (!nick || !item) { $('compra-cotacao').textContent = 'Escolha a conta e o item.'; return; }
  $('compra-confirmar').hidden = true;
  cotacaoAtual = null;
  $('compra-cotacao').textContent = 'Pedindo o preço ao jogo…';
  const r = await ctl.mercado.cotar(nick, { itemId: item.itemId, moeda: $('compra-moeda').value, qtd: lerNumero($('compra-qtd').value) });
  if (!r.ok) { $('compra-cotacao').textContent = `Sem preço: ${r.motivo}.`; return; }
  const c = r.cotacao;
  if (!(c.qtd > 0)) { $('compra-cotacao').textContent = 'Ninguém está vendendo esse item agora.'; return; }
  cotacaoAtual = { nick, ...c };
  const partes = [`${inteiro(c.qtd)}× ${c.nome} por até ${inteiro(c.total)} ${moedaTexto(c.moeda)} (até ${inteiro(c.precoMax)} cada)`, `a conta tem ${inteiro(c.saldo)} ${moedaTexto(c.moeda)}`];
  if (c.daCasa?.length) partes.push(`inclui anúncio de conta sua (${c.daCasa.join(', ')})`);
  if (c.preso) partes.push('item que fica preso na conta (não dá para anunciar de novo)');
  partes.push('o preço vale por 1 min');
  $('compra-cotacao').replaceChildren(...comPontos(partes));
  $('compra-confirmar').hidden = false;
}

function confirmarCompra() {
  if (!cotacaoAtual) return;
  const c = cotacaoAtual;
  if (!confirmar(`Comprar ${inteiro(c.qtd)}× ${c.nome} por até ${inteiro(c.total)} ${moedaTexto(c.moeda)} na conta ${c.nick}?`)) return;
  const r = ctl.mercado.comprarLote(c.nick, c.seq);
  cotacaoAtual = null;
  $('compra-confirmar').hidden = true;
  $('compra-cotacao').textContent = r.ok ? `Compra enviada: ${r.registro.descricao}. O resultado aparece abaixo quando o jogo responder.` : `Não comprou: ${r.motivo}.`;
  desenharCompras();
}

function desenharCompras() {
  const h = ctl.mercado.contexto().historico;
  $('compra-historico').replaceChildren(...(h.length ? h.slice(0, 10).map((r) => el('li', {
    texto: `${new Date(r.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} · ${r.nick} · ${r.descricao} · ${inteiro(r.valor)} ${moedaTexto(r.moeda)} · ${r.estadoTexto}`,
  })) : [el('li', { class: 'discreto', texto: 'Nenhuma compra pelo app ainda.' })]));
}

function desenharLoja() {
  const nick = $('loja-conta').value;
  const antes = $('loja-item').value;
  const op = nick ? ctl.estadoReab(nick).opcoes : { pocoes: [], revives: [], bolas: [] };
  const todas = [...op.pocoes, ...op.revives, ...op.bolas];
  $('loja-item').replaceChildren(...(todas.length ? todas.map((o) => el('option', { value: `${o.kind}:${o.id}`, texto: `${o.nome} — ${inteiro(o.preco)} de ouro` })) : [el('option', { value: '', texto: 'A lista chega com a conta online' })]));
  if (todas.some((o) => `${o.kind}:${o.id}` === antes)) $('loja-item').value = antes;
}

function comprarNaLoja() {
  const nick = $('loja-conta').value;
  const [kind, id] = $('loja-item').value.split(':');
  const qtd = lerNumero($('loja-qtd').value);
  const nome = $('loja-item').selectedOptions[0]?.textContent.split(' — ')[0] ?? 'item';
  if (!nick || !kind) return;
  if (!confirmar(`Comprar ${inteiro(qtd)} ${nome} na loja de ouro para ${nick}?`)) return;
  const r = ctl.mercado.comprarNaLoja(nick, { kind, id: Number(id), qtd });
  avisar(r.ok ? `Compra na loja enviada: ${inteiro(qtd)} ${nome} por ${inteiro(r.custo)} de ouro.` : `Não comprou: ${r.motivo}.`, 6000);
}

function desenharFinancas() {
  const ex = ctl.mercado.extrato($('fin-conta').value || null, Number($('fin-dias').value));
  const nomes = { ouro: 'Ouro', gemas: 'Gemas', diamantes: 'Diamantes' };
  $('fin-moedas').replaceChildren(...Object.entries(ex.porMoeda).map(([m, v]) => el('div', {}, el('dt', { texto: `${nomes[m] ?? m} (saldo)` }), el('dd', { texto: `${v.saldo >= 0 ? '+' : ''}${curto(v.saldo)}` }))));
  $('fin-categorias').replaceChildren(...(ex.porCategoria.length ? ex.porCategoria.map((c) => el('li', {}, c.nome, `: ${c.total >= 0 ? '+' : ''}${inteiro(c.total)} `, c.moeda, ` (${c.n})`)) : [el('li', { class: 'discreto', texto: 'Nada no período. Vendas, compras e diamantes entram aqui quando o app vê.' })]));
  $('fin-lancamentos').replaceChildren(...ex.lancamentos.slice(0, 30).map((l) => el('li', {},
    new Date(l.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), ' · ', fixo(l.nick), ' · ', l.desc, ' · ', `${l.valor >= 0 ? '+' : ''}${inteiro(l.valor)} `, l.moeda,
  )));
}

function calcularPreco() {
  const r = ctl.mercado.simular({
    tipo: $('prec-tipo').value, moeda: $('prec-moeda').value, preco: lerNumero($('prec-preco').value),
    qtd: lerNumero($('prec-qtd').value) || 1, dias: lerNumero($('prec-dias').value) || 7, receber: lerNumero($('prec-receber').value),
  });
  const m = moedaTexto($('prec-moeda').value);
  const partes = [];
  if (r.ok) {
    partes.push(`Total ${inteiro(r.total)} ${m}, taxa ${inteiro(r.taxa)} (${r.pctEfetivo.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%), você recebe ${inteiro(r.liquido)}`);
    if (r.diaria) partes.push(`diária do anúncio: ${inteiro(r.diaria.total)} em ${r.diaria.dias} dias`);
  } else if (r.erro && lerNumero($('prec-preco').value)) partes.push(r.erro);
  if (r.paraReceber) partes.push(`para receber ${inteiro(r.paraReceber.liquido)}, anuncie a ${inteiro(r.paraReceber.preco)} cada`);
  $('prec-resultado').textContent = partes.join(' · ') || 'Digite o preço ou quanto quer receber.';
}

// ---------- trocar hunt ----------

function abrirTrocaDeHunt(nick) {
  const hunts = ctl.huntsDaConta(nick).filter((h) => h.liberada).reverse();
  const d = $('dialogo-hunt');
  $('dialogo-hunt-titulo').replaceChildren('Trocar hunt', ' · ', fixo(nick));
  $('dialogo-hunt-lista').replaceChildren(...(hunts.length
    ? hunts.map((h) => el('li', {}, el('button', { type: 'button', 'aria-current': h.atual ? 'true' : null, onclick: () => { d.close(); irPara(nick, h.slug, h.nome); } },
      el('span', { texto: h.nome }), el('span', { class: 'discreto', texto: h.atual ? 'aqui' : `nv ${inteiro(h.nivel)}` }))))
    : [el('li', { class: 'discreto', texto: 'A lista de hunts chega quando a conta conecta.' })]));
  d.showModal();
}

// ---------- detalhes da conta (caça ao vivo, ausência, automações) ----------

let contaAberta = null;
let timerDetalhes = null;
const pct = (v, casas = 1) => (v == null || !Number.isFinite(v) ? '—' : `${(v * 100).toLocaleString('pt-BR', { maximumFractionDigits: casas })}%`);
const horasTexto = (h) => (h == null || !Number.isFinite(h) ? null : h < 1 ? `${Math.max(1, Math.round(h * 60))} min` : h < 48 ? `${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}` : `${Math.round(h / 24)} dias`);
const vezes = (m) => `×${Number(m).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;

function abrirDetalhes(nick) {
  contaAberta = nick;
  $('conta-titulo').textContent = nick;
  $('auto-estado').textContent = '';
  desenharDetalhes();
  desenharChances();
  desenharAutomacoes();
  const d = $('dialogo-conta');
  if (!d.open) d.showModal();
  clearInterval(timerDetalhes);
  timerDetalhes = setInterval(() => { if (d.open) desenharDetalhes(); else clearInterval(timerDetalhes); }, 5000);
}

function desenharDetalhes() {
  if (!contaAberta) return;
  const d = ctl.extras.detalhe(contaAberta);
  if (!d.ok) {
    $('conta-ao-vivo').replaceChildren();
    $('conta-ritmo').replaceChildren();
    $('conta-linhas').replaceChildren(el('li', { texto: d.motivo }));
    return;
  }
  const r = d.ritmo;
  const k = d.contagem;
  $('conta-ao-vivo').replaceChildren(...visor([
    ['Abates', inteiro(k.abates)], ['Capturas', inteiro(k.capturas)], ['Shiny', `${inteiro(k.shinies)}/${inteiro(k.shiniesVistos)}`],
  ]).childNodes);
  $('conta-ritmo').replaceChildren(...visor([
    ['Abates/h', r ? curto(r.abatesH) : '—'], ['Ouro/h', r ? curto(r.ouroH) : '—', 'ganho'], ['Lucro/h', d.custos.lucroH != null ? curto(d.custos.lucroH) : '—', d.custos.lucroH > 0 ? 'ganho' : d.custos.lucroH < 0 ? 'perda' : null],
  ]).childNodes);
  const linhas = [];
  const b = d.xp.bonus;
  if (b?.itens?.length) linhas.push(el('li', {}, 'Bônus de XP:', ' ', ...comPontos(b.itens.map((i) => el('span', {}, i.nome, ' ', el('b', { texto: vezes(i.mult) }))))));
  if (b) linhas.push(el('li', {}, `XP do treinador ${vezes(b.treinador)}`, ' · ', `do pokémon ${vezes(b.pokemon)}`));
  const pt = d.painel.treinador?.progresso;
  const pp = d.painel.pokemon?.progresso;
  const prox = [pt?.horas != null ? `treinador em ${horasTexto(pt.horas)}` : null, pp?.horas != null ? `pokémon em ${horasTexto(pp.horas)}` : null].filter(Boolean);
  if (prox.length) linhas.push(el('li', {}, 'Próximo nível:', ' ', ...comPontos(prox)));
  if (k.desmaios) linhas.push(el('li', { class: 'texto-alerta' }, `${k.desmaios} desmaio${k.desmaios === 1 ? '' : 's'} nesta abertura`));
  linhas.push(el('li', {}, `Gasto da caça: ${curto(d.custos.custo)} de ouro`, ' · ', `online ${duracao(d.horas * 3_600_000)}`));
  $('conta-linhas').replaceChildren(...linhas);
  $('conta-capturas').replaceChildren(...d.capturas.map((c) => el('li', {},
    new Date(c.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), ' · ', fixo(c.nome ?? 'Pokémon'), c.nivel != null ? ` nv ${c.nivel}` : '', c.shiny ? ' ✦' : '')));
  const hm = d.huntMelhor;
  $('conta-hunt-melhor').hidden = !hm;
  if (hm) $('conta-hunt-melhor').replaceChildren(el('span', {}, 'Hunt melhor:', ' ', fixo(hm.nome), ' ', el('b', { class: 'ganho', texto: `+${hm.ganho}% XP/h` })), botao('Trocar', () => { $('dialogo-conta').close(); abrirTrocaDeHunt(contaAberta); }, { class: 'pequeno' }));
  desenharAusencia();
}

async function desenharChances() {
  const nick = contaAberta;
  $('conta-chances').textContent = 'Calculando as chances…';
  const c = await ctl.extras.chances(nick);
  if (nick !== contaAberta) return;
  if (c.erro || !c.hunt) { $('conta-chances').textContent = c.erro ?? ''; return; }
  const umEm = (x) => (x > 0 ? `1 em ${inteiro(1 / x)}` : '—');
  $('conta-chances').replaceChildren(...comPontos([
    `Captura média nesta hunt: ${pct(c.hunt.captura)}`,
    c.hunt.shiny > 0 ? `shiny ${umEm(c.hunt.shiny)}` : null,
    c.bola?.nome ? el('span', {}, 'bola', ' ', fixo(c.bola.nome)) : null,
  ]));
}

function desenharAusencia() {
  if (!contaAberta) return;
  const r = ctl.extras.ausencia(contaAberta, lerNumero($('ausencia-horas').value) || 8);
  if (!r.ok) { $('ausencia-lista').replaceChildren(); $('ausencia-nota').textContent = r.motivo; return; }
  if (!r.linhas.length) {
    $('ausencia-lista').replaceChildren();
    $('ausencia-nota').textContent = 'O gasto por hora aparece depois de alguns minutos caçando nesta abertura.';
    return;
  }
  $('ausencia-lista').replaceChildren(...r.linhas.map((l) => el('li', { class: l.falta ? 'falta' : null },
    fixo(l.nome), ': ', `gasta ${inteiro(l.precisa)}`, ' · ', `tem ${inteiro(l.tem)}`, ' · ', l.falta ? el('b', { texto: `falta ${inteiro(l.falta)}` }) : 'dá')));
  $('ausencia-nota').replaceChildren(...comPontos([
    `No gasto por hora medido nesta abertura, para ${r.horas} h.`,
    r.custo ? `Comprar o que falta sai por ~${curto(r.custo)} de ouro na loja.` : null,
    'Comprar é com você (ou com o Reabastecer, se estiver ligado).',
  ]));
}

function desenharAutomacoes(r = ctl.extras.automacoes(contaAberta)) {
  const sem = !r.ok;
  for (const id of ['auto-bola', 'auto-pocao', 'auto-revive']) $(id).disabled = sem || !r.online;
  if (sem) { $('auto-vip').textContent = r.motivo; return; }
  $('auto-vip').textContent = r.vip.ativo ? (r.vip.permanente ? 'VIP permanente' : r.vip.ate ? `VIP até ${new Date(r.vip.ate).toLocaleDateString('pt-BR')}` : 'VIP ativo') : 'Sem VIP: a bola automática só liga com VIP.';
  $('auto-bola').value = r.bola.modo;
  $('auto-bola').disabled = !r.online || !r.vip.ativo;
  $('auto-pocao').checked = r.pocao.ligada;
  $('auto-revive').checked = r.revive.ligado;
  if (!r.online) $('auto-estado').textContent = 'A conta precisa estar online para mudar.';
}

async function mudarAutomacao(pedido) {
  const nick = contaAberta;
  $('auto-estado').textContent = 'Mudando no jogo…';
  const r = await ctl.extras.mudarAutomacoes(nick, pedido);
  if (nick !== contaAberta) return;
  $('auto-estado').textContent = r.ok ? (r.pendente ? 'Pedido enviado; o jogo ainda não confirmou.' : 'Mudou no jogo.') : `Não mudou: ${r.motivo}.`;
  desenharAutomacoes(r.ok ? r : undefined);
}

// ---------- versões, novidades e relatório de erro ----------

const CHAVE_VERSOES = 'prefs/versoes.json';
let versoes = { vista: null, conferidaEm: 0, ultima: null, avisada: null };
const salvarVersoes = () => armazem.gravar(CHAVE_VERSOES, JSON.stringify(versoes)).catch(() => {});

const listaDeNovidades = (lista) => lista.map((n) => el('li', {}, el('b', { translate: 'no', texto: `PokeHubIdle ${n.versao}` }), el('ul', {}, ...n.itens.map((t) => el('li', { texto: t })))));

async function carregarVersoes() {
  try { const c = await armazem.ler(CHAVE_VERSOES); if (c?.texto) versoes = { ...versoes, ...JSON.parse(c.texto) }; } catch { /* começa do zero */ }
  // Novidades: uma vez depois de cada atualização (na primeira instalação, nada).
  const n = novidadesDoApp(versoes.vista, VERSAO);
  if (n.gravar) { versoes.vista = n.gravar; salvarVersoes(); }
  if (n.mostrar.length) {
    $('novidades-agora').replaceChildren(...listaDeNovidades(n.mostrar));
    $('dialogo-novidades').showModal();
  }
}

async function conferirVersao({ forcar = false } = {}) {
  if (!forcar && Date.now() - (versoes.conferidaEm ?? 0) < 12 * 3_600_000) { desenharVersao(); return; }
  try {
    const r = await buscar(ULTIMA_VERSAO, { headers: { Accept: 'application/vnd.github+json' } });
    versoes.conferidaEm = Date.now();
    if (r.status === 404) versoes.ultima = null; // nenhuma versão publicada ainda
    else if (r.ok) versoes.ultima = lerUltimaVersao(await r.json());
    else throw new Error(`HTTP ${r.status}`);
    salvarVersoes();
    if (haVersaoNova(VERSAO, versoes.ultima) && versoes.avisada !== versoes.ultima.versao) {
      versoes.avisada = versoes.ultima.versao;
      salvarVersoes();
      ctl?.avisar({ tipo: 'conta', titulo: `Versão nova do PokeHubIdle: ${versoes.ultima.versao}`, texto: 'Baixe o APK na página de versões (Ajustes > Versão e novidades).' }, { forcar: true });
    }
  } catch (erro) {
    if (forcar) avisar(`Não deu para conferir a versão: ${erro.message}`, 6000);
    anotar(`Versão nova: ${erro.message}`);
  }
  desenharVersao();
}

function desenharVersao() {
  const u = versoes.ultima;
  const nova = haVersaoNova(VERSAO, u);
  const quando = versoes.conferidaEm ? new Date(versoes.conferidaEm).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : null;
  $('versao-estado').replaceChildren(
    el('p', { class: nova ? 'destaque' : null }, ...(nova ? ['Versão nova:', ' ', el('b', { translate: 'no', texto: u.versao }), ' ', `(você está na ${VERSAO})`] : [`Você está na versão ${VERSAO}`, u ? ', a mais nova publicada.' : '.'])),
    ...(quando ? [el('p', { class: 'discreto' }, 'Conferido em', ' ', quando)] : []),
  );
  $('versao-pagina').classList.toggle('principal', nova);
  $('novidades-lista').replaceChildren(...listaDeNovidades(NOVIDADES_APP.slice(0, 4)));
}

async function abrirPaginaDeVersoes() {
  const url = haVersaoNova(VERSAO, versoes.ultima) ? versoes.ultima.url : PAGINA_VERSOES;
  try { await android.abrirPagina(url); } catch (erro) { avisar(`Não abriu a página: ${erro.message}`, 6000); }
}

let relatorioAtual = null;
async function montarRelatorioDoApp() {
  let b = {};
  try { b = await android.bateria(); } catch { /* sem dados do aparelho */ }
  const contas = ctl ? ctl.cartoes().map((c) => ({ nick: c.nick, status: c.status, nivel: c.nivel })) : [];
  const texto = montarRelatorio({
    versao: VERSAO,
    modo: b.pc ? 'PC' : 'Android',
    sistema: b.pc ? `PC (${b.modelo ?? '?'})` : `${b.fabricante ?? '?'} ${b.modelo ?? '?'} · Android ${b.android ?? '?'}`,
    electron: '-', node: '-',
    idioma: globalThis.I18N?.idioma ?? 'pt',
    contas,
    prefs: { avisos: ctl?.prefs, reabastecer: ctl?.reab?.config, tema: globalThis.TEMA?.atual, parado: ctl?.parado },
    registros: registro,
  }).replace(/^Hub: /m, 'App: ').replace(/^Electron: .*\n/m, '').replace('== Registro do hub', '== Registro do app');
  relatorioAtual = texto;
  $('relatorio-texto').textContent = texto;
  $('relatorio-texto').hidden = false;
  $('relatorio-salvar').hidden = false;
}

async function salvarRelatorio() {
  if (!relatorioAtual) return;
  const d = new Date();
  const p2 = (n) => String(n).padStart(2, '0');
  const nome = `relatorio-pokehubidle-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.txt`;
  try {
    const r = await android.salvarArquivo(nome, relatorioAtual);
    avisar(`Relatório salvo em ${r.onde}.`, 8000);
  } catch (erro) { avisar(`O relatório não salvou: ${erro.message}`, 8000); }
}

// ---------- Atividade e Parar tudo ----------

function desenharAtividade() {
  if (!ctl) return;
  const a = ctl.extras.atividade();
  $('atividade-novos').hidden = !a.novos;
  $('atividade-novos').textContent = `${a.novos} novo${a.novos === 1 ? '' : 's'}`;
  if (!$('bloco-atividade').open) return;
  $('atividade-lista').replaceChildren(...(a.lista.length ? a.lista.map((x) => el('li', {},
    el('span', { class: 'hora', texto: new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }),
    el('b', { texto: x.titulo }), x.texto ? el('span', { texto: x.texto }) : null))
    : [el('li', { class: 'discreto', texto: 'Nenhum aviso ainda.' })]));
}

function desenharParado() {
  const parado = !!ctl?.parado;
  $('faixa-parado').hidden = !parado;
  $('parar-tudo').hidden = parado;
}

async function irPara(nick, slug, nome) {
  avisar(`${nick}: indo para ${nome}…`);
  const r = await ctl.trocarHunt(nick, slug);
  avisar(r.ok ? `${nick}: agora em ${nome}` : `${nick}: não trocou — ${r.motivo}`, 6000);
  desenharContas();
  if (abaAtual === 'cacar' && r.ok) calcularCacar();
}

// ---------- onde caçar ----------

function prepararCacar() {
  const sel = $('cacar-conta');
  const nicks = [...ctl.hub.sessoes.keys()];
  const antes = sel.value;
  sel.replaceChildren(...nicks.map((n) => el('option', { value: n, texto: n })));
  if (nicks.includes(antes)) sel.value = antes;
}

async function calcularCacar() {
  const nick = $('cacar-conta').value;
  if (!nick) { $('cacar-estado').textContent = 'Nenhuma conta no app.'; return; }
  const bt = $('cacar-calcular');
  bt.disabled = true;
  $('cacar-estado').textContent = 'Calculando (na primeira vez baixa os dados do jogo)…';
  $('cacar-lista').replaceChildren();
  const r = await ctl.ondeCacar(nick, ordemCacar, (f) => { $('cacar-estado').textContent = `Calculando… ${Math.round(f * 100)}%`; });
  bt.disabled = false;
  if (!r.ok) { $('cacar-estado').textContent = r.erro ?? 'Não deu para calcular.'; return; }
  const partes = [`${r.liberadas} hunts liberadas`, r.pokemon?.nome ? `com ${r.pokemon.nome}` : null];
  if (r.sazonal?.tipo) partes.push(`Tipo do dia: ${r.sazonal.tipo}`);
  if (r.prey?.length) partes.push(`Prey: ${r.prey.map((p) => `${p.nome}${p.texto ? ` (${p.texto})` : ''}`).join(', ')}`);
  if (r.ajuste?.aplicado) partes.push(`ajustado pelo ritmo medido (${Math.round(r.ajuste.fator * 100)}%)`);
  $('cacar-estado').textContent = partes.filter(Boolean).join(' · ');
  const campo = ordemCacar === 'ouro' ? 'ouroH' : ordemCacar === 'shiny' ? 'shinyH' : 'xpH';
  const linhas = [...r.linhas];
  if (r.atual && !linhas.some((l) => l.slug === r.atual.slug)) linhas.push(r.atual);
  $('cacar-lista').replaceChildren(...linhas.map((l, i) => {
    const atual = r.atual?.slug === l.slug;
    return el('li', { class: atual ? 'atual' : null },
      el('span', { class: 'hunt-nome', translate: 'no', texto: `${atual && i >= r.linhas.length ? '' : `${i + 1}. `}${l.nome}` }),
      el('span', { class: 'hunt-num' },
        'XP/h ', el('strong', { texto: curto(l.xpH) }), ' · Ouro/h ', el('strong', { texto: curto(l.ouroH) }),
        campo === 'shinyH' ? [' · Shiny/h ', el('strong', { texto: (Number(l.shinyH) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) })] : null,
        ` · nv ${inteiro(l.nivel)}`),
      atual ? el('span', { class: 'aqui', texto: 'aqui' }) : botao('Ir', () => irPara(nick, l.slug, l.nome)),
    );
  }));
  if (r.avisos?.length) $('cacar-estado').textContent += ` · ${r.avisos.join(' ')}`;
}

// ---------- reabastecer ----------

let reabRegras = [];

function desenharReab() {
  const sel = $('reab-conta');
  const nicks = [...ctl.hub.sessoes.keys()];
  const antes = sel.value;
  sel.replaceChildren(...nicks.map((n) => el('option', { value: n, texto: n })));
  if (nicks.includes(antes)) sel.value = antes;
  const nick = sel.value;
  if (!nick) { $('reab-situacao').textContent = 'Entre numa conta para configurar.'; return; }
  const e = ctl.estadoReab(nick);
  $('reab-ligado').checked = e.ligado;
  $('reab-max').value = inteiro(e.ouroMaxPorDia);
  $('reab-reserva').value = inteiro(e.reservaOuro);
  reabRegras = e.regras.map((r) => ({ ...r }));
  desenharRegras(e);
  const todas = [...e.opcoes.pocoes, ...e.opcoes.bolas, ...e.opcoes.revives].filter((o) => !reabRegras.some((r) => r.kind === o.kind && r.id === o.id));
  $('reab-novo').replaceChildren(el('option', { value: '', texto: todas.length ? 'Escolha…' : (e.online ? 'Nada mais para incluir' : 'A lista chega com a conta online') }),
    ...todas.map((o) => el('option', { value: `${o.kind}:${o.id}`, texto: `${o.nome} — ${inteiro(o.preco)} de ouro` })));
  const sit = [`Gasto hoje nesta conta: ${curto(e.gastoHoje)} de ouro`, `ouro na conta: ${curto(e.ouro)}`];
  if (e.projecao) sit.push(`no ritmo de agora: ${curto(e.projecao.porDia)}/dia${e.projecao.passa ? ' (passa do limite)' : ''}`);
  if (e.avisos.length) sit.push(e.avisos.join('; '));
  $('reab-situacao').replaceChildren(...comPontos(sit));
  $('reab-historico').replaceChildren(...e.historico.slice(0, 6).map((h) => el('li', {},
    new Date(h.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), ' · ', `${inteiro(h.qtd)} `, fixo(h.nome), ' · ',
    `${curto(h.custo)} de ouro`, ' · ', h.confirmado === true ? 'confirmada' : h.confirmado === false ? 'não apareceu no estoque' : 'conferindo',
  )));
}

function desenharRegras(e) {
  $('reab-regras').replaceChildren(...reabRegras.map((r, i) => el('li', {},
    el('div', { class: 'regra-topo' },
      el('label', { class: 'linha alternar' }, el('input', { type: 'checkbox', checked: r.ligado, onchange: (ev) => { reabRegras[i].ligado = ev.target.checked; } }), fixo(r.nome), r.estoque != null && e?.online ? [' · ', `tem ${inteiro(r.estoque)}`] : null),
      botao('Tirar', () => { reabRegras.splice(i, 1); desenharRegras(e); }, { class: 'discreto-btn' }),
    ),
    el('div', { class: 'regra-campos' },
      el('label', {}, 'Comprar quando tiver menos de', el('input', { type: 'text', inputmode: 'numeric', value: inteiro(r.abaixoDe), onchange: (ev) => { reabRegras[i].abaixoDe = lerNumero(ev.target.value); } })),
      el('label', {}, 'Quantidade', el('input', { type: 'text', inputmode: 'numeric', value: inteiro(r.comprar), onchange: (ev) => { reabRegras[i].comprar = lerNumero(ev.target.value); } })),
    ),
  )));
}

async function salvarReab() {
  const nick = $('reab-conta').value;
  if (!nick) return;
  const novo = $('reab-novo').value;
  if (novo) {
    const [kind, id] = novo.split(':');
    const nome = $('reab-novo').selectedOptions[0]?.textContent.split(' — ')[0] ?? '';
    reabRegras.push({ kind, id: Number(id), nome, ligado: true, abaixoDe: kind === 'ball' ? 1000 : 100, comprar: kind === 'ball' ? 2000 : 1000 });
  }
  if (reabRegras.length > 6) { avisar('No máximo 6 itens no reabastecer.', 5000); return; }
  await ctl.salvarReabastecer(nick, {
    ligado: $('reab-ligado').checked,
    ouroMaxPorDia: lerNumero($('reab-max').value),
    reservaOuro: lerNumero($('reab-reserva').value),
    regras: reabRegras.map(({ kind, id, nome, ligado, abaixoDe, comprar }) => ({ kind, id, nome, ligado, abaixoDe, comprar })),
  });
  avisar('Reabastecer salvo.', 3000);
  desenharReab();
}

// ---------- avisos e volta à hunt ----------

function desenharAvisos() {
  const p = ctl.prefs;
  $('avisos-ligado').checked = p.avisos.ligado;
  $('volta-hunt').checked = p.voltaHunt?.ligado !== false;
  $('avisos-tipos').replaceChildren(...TIPOS_DO_APP.map((t) => el('li', {},
    el('label', { class: 'linha alternar' }, el('input', { type: 'checkbox', checked: p.avisos.tipos[t] !== false, disabled: !p.avisos.ligado, onchange: async (ev) => { await ctl.mudarPrefs({ tipo: t, tipoLigado: ev.target.checked }); } }), ROTULOS_AVISO[t] ?? t),
  )));
}

// ---------- tela apagada e VPN ----------

function itemDeAjuste(texto, feito, rotuloBotao, acao) {
  const li = el('li', {}, el('span', { texto }));
  if (rotuloBotao === null) return li;
  li.append(feito ? el('span', { class: 'feito', texto: '✓ feito' }) : botao(rotuloBotao, async () => { await acao(); setTimeout(desenharAjustes, 1500); }));
  return li;
}

async function desenharAjustes() {
  let b;
  try { b = await android.bateria(); } catch { return; }
  if (b.pc) {
    $('ajustes').replaceChildren(el('li', {}, el('span', { texto: 'Versão de PC: as contas ficam ligadas enquanto o app estiver aberto. Não feche a janela; minimizar pode.' })));
    $('bloco-medicao').hidden = true;
    $('versao').textContent = `PokeHubIdle ${VERSAO} · PC (${b.modelo})`;
    return;
  }
  const xiaomi = /xiaomi|redmi|poco/i.test(`${b.fabricante} ${b.modelo}`);
  const itens = [
    itemDeAjuste('Notificações liberadas (a fixa mostra as contas online; os avisos chegam por elas)', b.notificacoes, 'Liberar', () => android.pedirNotificacoes()),
    itemDeAjuste('Bateria sem restrição para o PokeHubIdle', b.semOtimizacao, 'Ajustar', () => android.pedirSemOtimizacao()),
  ];
  if (xiaomi) {
    itens.push(
      itemDeAjuste('Xiaomi: início automático ligado', false, 'Abrir', () => android.abrirInicioAutomatico()),
      itemDeAjuste('Xiaomi: Economia de bateria em "Sem restrições" (Ajustes do app > Bateria)', false, 'Abrir', () => android.abrirAjustesDoApp()),
      itemDeAjuste('Xiaomi: trave o app nos recentes (segure o cartão do app e toque no cadeado)', false, null, null),
    );
  }
  $('ajustes').replaceChildren(...itens);
  $('versao').textContent = `PokeHubIdle ${VERSAO} · ${b.fabricante} ${b.modelo} · Android ${b.android}`;
}

let ultimaVpn = null;
async function conferirVpn() {
  try {
    const r = await android.vpn();
    ultimaVpn = r;
    ctl.informarVpn(r);
    $('vpn-estado').textContent = r.vpn ? `Atenção: ${r.motivos.join('; ')}. O PokeIdle bloqueia conexão por VPN ou proxy.` : 'Sem VPN nem proxy no aparelho.';
  } catch { /* sem a ponte */ }
}

// ---------- medição do teste da noite ----------

async function amostra() {
  const r = await android.medicao();
  const quedas = Object.fromEntries(ctl.cartoes().map((c) => [c.nick, c.quedas]));
  return { em: r.em, bateria: r.bateria, carregando: !!r.carregando, bytes: Number(r.bytes) || 0, rede: r.rede, quedas };
}

async function anotarMedicao() {
  if (!medidor?.medindo) return;
  try { await medidor.anotar(await amostra()); } catch (erro) { anotar(`Medição: ${erro.message}`); }
  if (abaAtual === 'ajustes') desenharMedicao();
}

function desenharMedicao() {
  if (!medidor) return;
  const r = medidor.resumo();
  $('medicao-comecar').hidden = !!r?.medindo;
  $('medicao-parar').hidden = !r?.medindo;
  $('medicao-comecar').textContent = r ? 'Começar de novo' : 'Começar medição';
  $('bloco-medicao').open = !!r?.medindo || $('bloco-medicao').open;
  if (!r) {
    $('medicao-numeros').replaceChildren();
    $('medicao-detalhe').textContent = 'Nenhuma medição ainda.';
    return;
  }
  const dec = (v, casas = 1) => (v == null ? '—' : v.toLocaleString('pt-BR', { maximumFractionDigits: casas }));
  $('medicao-numeros').replaceChildren(
    el('div', {}, el('dt', { texto: 'Bateria/h' }), el('dd', { texto: r.bateria.porHora == null ? '—' : `${dec(r.bateria.porHora)}%` })),
    el('div', {}, el('dt', { texto: 'Dados/h' }), el('dd', { texto: r.dados.porHoraMB == null ? '—' : `${dec(r.dados.porHoraMB)} MB` })),
    el('div', {}, el('dt', { texto: '4G/h' }), el('dd', { texto: r.dados.celularPorHoraMB == null ? '—' : `${dec(r.dados.celularPorHoraMB)} MB` })),
  );
  const quedas = Object.entries(r.quedas).map(([n, q]) => `${n} ${q}`).join(', ');
  const partes = [
    el('span', {}, r.medindo ? 'Medindo há' : 'Mediu', ' ', duracao(r.horas * 3_600_000)),
    el('span', {}, `bateria ${dec(r.bateria.inicio, 0)}% → ${dec(r.bateria.agora, 0)}%`, ' (', `${dec(r.bateria.horasFora)} h fora da tomada`, r.bateria.carregou ? ['; ', 'carregou no meio'] : null, ')'),
    `dados ${dec(r.dados.totalMB)} MB (4G ${dec(r.dados.celularMB)} MB, Wi-Fi ${dec(r.dados.wifiMB)} MB)`,
    quedas ? el('span', {}, 'quedas no período:', ' ', fixo(quedas)) : null,
  ];
  if (r.bateria.porHora == null) partes.push('o número por hora aparece com 30 min fora da tomada');
  $('medicao-detalhe').replaceChildren(...comPontos(partes));
}

async function comecarMedicao() {
  if (medidor.resumo()?.medindo === false && !confirmar('Apagar a medição anterior e começar outra?')) return;
  await medidor.comecar(await amostra());
  anotar('Medição de bateria e dados começou');
  desenharMedicao();
}

async function pararMedicao() {
  const r = await medidor.parar(await amostra());
  anotar(`Medição parada: bateria ${r.bateria.porHora == null ? '—' : `${r.bateria.porHora.toFixed(1)}%/h`}, dados ${r.dados.porHoraMB == null ? '—' : `${r.dados.porHoraMB.toFixed(1)} MB/h`}`);
  desenharMedicao();
}

// ---------- backup ----------

async function exportar() {
  const nome = `pokehubidle-backup-${new Date().toISOString().slice(0, 10)}.json`;
  try {
    const r = await android.salvarArquivo(nome, ctl.exportar());
    avisar(`Backup salvo em ${r.onde}.`, 6000);
    anotar(`Backup exportado: ${r.onde}`);
  } catch (erro) { avisar(`Backup não salvou: ${erro.message}`, 6000); }
}

function importar(ev) {
  const arq = ev.target.files?.[0];
  if (!arq) return;
  const leitor = new FileReader();
  leitor.onload = async () => {
    const r = await ctl.importar(String(leitor.result ?? ''));
    avisar(r.ok ? `Importado: ${r.feitos.join(', ')}.` : `Não importei: ${r.motivo}.`, 6000);
    ev.target.value = '';
    if (r.ok) { desenharReab(); desenharAvisos(); desenharContas(); }
  };
  leitor.onerror = () => avisar('Não consegui ler o arquivo.', 5000);
  leitor.readAsText(arq);
}

// ---------- início ----------

function ligarTela() {
  for (const b of document.querySelectorAll('.abas button')) b.addEventListener('click', () => mostrarAba(b.dataset.aba));
  $('adicionar').addEventListener('click', adicionar);
  $('cacar-calcular').addEventListener('click', calcularCacar);
  for (const b of document.querySelectorAll('.segmentos button')) {
    b.addEventListener('click', () => {
      ordemCacar = b.dataset.ordem;
      for (const x of document.querySelectorAll('.segmentos button')) x.setAttribute('aria-checked', String(x === b));
    });
  }
  $('reab-conta').addEventListener('change', desenharReab);
  $('reab-salvar').addEventListener('click', salvarReab);
  $('avisos-ligado').addEventListener('change', async (ev) => { await ctl.mudarPrefs({ avisosLigado: ev.target.checked }); desenharAvisos(); });
  $('volta-hunt').addEventListener('change', async (ev) => { await ctl.mudarPrefs({ voltaHunt: ev.target.checked }); });
  $('backup-exportar').addEventListener('click', exportar);
  $('idioma').value = globalThis.I18N?.idioma ?? 'pt';
  $('idioma').addEventListener('change', (ev) => { globalThis.I18N?.mudar(ev.target.value); });
  const marcarTema = () => {
    for (const b of document.querySelectorAll('#tema [data-tema]')) b.setAttribute('aria-checked', String(b.dataset.tema === globalThis.TEMA?.atual));
  };
  marcarTema();
  $('tema').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-tema]');
    if (!b) return;
    globalThis.TEMA?.mudar(b.dataset.tema);
    marcarTema();
  });
  $('medicao-comecar').addEventListener('click', comecarMedicao);
  $('parar-tudo').addEventListener('click', () => { ctl?.pararTudo(); desenharParado(); });
  $('versao-conferir').addEventListener('click', () => conferirVersao({ forcar: true }));
  $('versao-pagina').addEventListener('click', abrirPaginaDeVersoes);
  $('bloco-versao').addEventListener('toggle', () => { if ($('bloco-versao').open) desenharVersao(); });
  $('relatorio-montar').addEventListener('click', montarRelatorioDoApp);
  $('relatorio-salvar').addEventListener('click', salvarRelatorio);
  $('retomar-tudo').addEventListener('click', () => { ctl?.liberar(); desenharParado(); });
  $('bloco-atividade').addEventListener('toggle', () => { if ($('bloco-atividade').open && ctl) { ctl.extras.marcarVista(); desenharAtividade(); } });
  $('ausencia-horas').addEventListener('input', desenharAusencia);
  $('auto-bola').addEventListener('change', (ev) => mudarAutomacao({ autoBallSemParar: ev.target.value === 'semParar', autoBallAteCapturar: ev.target.value === 'ateCapturar' }));
  $('auto-pocao').addEventListener('change', (ev) => mudarAutomacao({ autoPotion: ev.target.checked }));
  $('auto-revive').addEventListener('change', (ev) => mudarAutomacao({ autoRevive: ev.target.checked }));
  $('dialogo-conta').addEventListener('close', () => { contaAberta = null; clearInterval(timerDetalhes); });
  $('passe-auto').addEventListener('change', async (ev) => { await ctl.mudarPrefs({ passe: ev.target.checked }); anotar(`Resgate do Passe ${ev.target.checked ? 'ligado' : 'desligado'}`); });
  $('chocadeira-auto').addEventListener('change', async (ev) => { await ctl.mudarPrefs({ chocadeira: ev.target.checked }); anotar(`Chocadeira automática ${ev.target.checked ? 'ligada' : 'desligada'}`); });
  $('galeria-conta').addEventListener('change', desenharGaleria);
  $('lives-ligado').addEventListener('change', async (ev) => {
    if (ev.target.checked && !confirmar('Ligar as lives? Cada live tocando gasta dados e bateria (no 4G, prefira 1 lugar e 160p).')) { ev.target.checked = false; return; }
    await ctl.lives.mudar({ ligado: ev.target.checked });
    desenharLives();
  });
  $('lives-bau').addEventListener('change', async (ev) => { await ctl.lives.mudar({ pegarBau: ev.target.checked }); });
  $('lives-entrar-twitch').addEventListener('click', async () => { await ctl.lives.entrar('twitch'); anotar('Twitch: tela de entrar fechada'); });
  $('lives-entrar-kick').addEventListener('click', async () => { await ctl.lives.entrar('kick'); anotar('Kick: tela de entrar fechada'); });
  $('mercado-ativo').addEventListener('change', salvarMonitor);
  $('mercado-cada').addEventListener('change', salvarMonitor);
  $('mercado-atualizar').addEventListener('click', () => { const r = ctl.mercado.atualizar(); avisar(r.ok ? 'Lendo os preços…' : `Não leu: ${r.motivo}.`, 4000); });
  $('mercado-observar').addEventListener('click', observar);
  $('compra-cotar').addEventListener('click', cotar);
  $('compra-confirmar').addEventListener('click', confirmarCompra);
  $('compra-gemas').addEventListener('change', async (ev) => {
    if (ev.target.checked && !confirmar('Liberar compras em Gemas? Cada compra continua precisando do seu toque em Confirmar.')) { ev.target.checked = false; return; }
    await ctl.mercado.ligarGemas(ev.target.checked);
    desenharMercado();
  });
  $('loja-conta').addEventListener('change', desenharLoja);
  $('loja-comprar').addEventListener('click', comprarNaLoja);
  $('fin-conta').addEventListener('change', desenharFinancas);
  $('fin-dias').addEventListener('change', desenharFinancas);
  $('prec-calcular').addEventListener('click', calcularPreco);
  $('bloco-registro').addEventListener('toggle', () => { if ($('bloco-registro').open) desenharRegistro(); });
  $('galeria-tipo').addEventListener('change', desenharGaleria);
  $('medicao-parar').addEventListener('click', pararMedicao);
  $('backup-importar').addEventListener('change', importar);
}

async function iniciar() {
  ligarTela();
  if (!noAndroid()) {
    avisar('Abra pelo app instalado no Android.');
    $('adicionar').disabled = true;
    return;
  }
  registrarConexao();
  const config = montarConfig({ userAgent: await android.userAgent(), tempos: { ping: 0 } });
  ctl = new Controle({ armazem, buscar, config, plataformaLives: livesNativas, principal: () => principal() });
  ctl.on('log', anotar);
  ctl.on('status', (e) => {
    desenharContas();
    atualizarServico();
    if (['erro', 'reconectando', 'bloqueada'].includes(e?.status)) conferirVpn();
  });
  ctl.on('mudou', () => desenharContas());
  ctl.on('atividade', () => desenharAtividade());
  ctl.on('parado', () => { desenharParado(); desenharContas(); });
  desenharParado();
  desenharAtividade();
  ctl.on('galeria', () => { if (abaAtual === 'jogo') desenharGaleria(); });
  ctl.on('mercado', () => { if (abaAtual === 'mercado') desenharMercado(); });
  ctl.on('aviso', (a) => {
    if (document.hidden) android.notificar({ ...a, titulo: tr(a.titulo), texto: tr(a.texto ?? '') }).catch((erro) => anotar(`Aviso no celular: ${erro.message}`));
    else avisar(`${tr(a.titulo)}${a.texto ? ` — ${tr(a.texto)}` : ''}`, 12_000);
  });
  ctl.on('token', async ({ nick, token }) => {
    const c = dados.get(nick);
    if (!c || !token) return;
    const nova = { ...c, token };
    dados.set(nick, nova);
    await cofre.guardarConta(nova).catch((erro) => anotar(`Cofre: ${erro.message}`));
    anotar(`${nick}: sessão renovada e guardada no cofre`);
  });
  await ctl.carregar();
  desenharAtividade();
  await carregarVersoes();
  setTimeout(() => conferirVersao(), 20_000);
  setInterval(() => conferirVersao(), 3_600_000);
  medidor = new Medidor({ armazem });
  await medidor.carregar();
  aoMudarRede((motivo) => anotar(`Rede: ${motivo}; reconectando as contas pela rede nova`));

  const contas = await cofre.contas();
  for (const c of contas) dados.set(c.nick, c);
  if (contas.length) await ligarServico();
  try {
    ctl.iniciar(contas);
    if (contas.length) anotar(`Conectando ${contas.length} conta${contas.length === 1 ? '' : 's'}`);
  } catch (erro) { avisar(erro.message); }
  mostrarAba('contas');
  await desenharAjustes();
  await conferirVpn();
  setInterval(() => { if (!document.hidden) desenharContas(); }, 5000);
  setInterval(conferirVpn, 5 * 60_000);
  // Uma amostra a cada 5 min (com a tela apagada pode atrasar; a conta usa o tempo real entre elas).
  setInterval(anotarMedicao, 5 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    anotarMedicao();
    desenharContas();
    if (abaAtual === 'jogo') desenharJogo();
    if (abaAtual === 'ajustes') desenharAjustes();
  });
  if (ultimaVpn?.vpn) mostrarAba('ajustes');
}

iniciar().catch((erro) => avisar(`Erro ao abrir: ${erro.message}`));
