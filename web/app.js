/* global document, confirm, FileReader */
// Etapa 3: as telas do app. Contas (cartões, trocar hunt, ver o jogo), Onde caçar, Ajustes
// (reabastecer, avisos, tela apagada, backup) e Registro. O trabalho fica em nucleo/app/controle.js.

import { VERSAO } from './versao.js';
import { montarConfig } from './nucleo/config-padrao.js';
import { Controle, ROTULOS_AVISO, TIPOS_DO_APP, TIPOS_GALERIA } from './nucleo/app/controle.js';
import { Medidor } from './nucleo/app/medidor.js';
import { NOVIDADES_APP, PAGINA_VERSOES, ULTIMA_VERSAO, haVersaoNova, lerUltimaVersao, novidadesDoApp } from './nucleo/app/versoes.js';
import { montarRelatorio } from './nucleo/relatorio-erro.js';
import { EnvioDiscord, mascararWebhook, webhookValido } from './nucleo/discord.js';
import { EnvioTelegram, mascararToken, tokenValido } from './nucleo/telegram.js';
import { APOIO, codigoPix } from './nucleo/pix.js';
import { horasComBoost } from './nucleo/planejador.js';
import { imagemDoAviso } from './nucleo/app/imagem-aviso.js';
import { android, aoMudarRede, armazem, buscar, cofre, livesNativas, noAndroid, noPc, pc, registrarConexao } from './adaptadores/android/plataforma.js';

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
  if (nome === 'lives') desenharLives();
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

// ---------- tela larga (PC): conta em foco, Lives ao lado e barra de baixo, como no hub ----------

const largo = globalThis.matchMedia('(min-width: 1000px)');
const GERAL = '*';
let foco = null;
try { foco = globalThis.localStorage.getItem('pokehub-foco'); } catch { /* sem armazenamento */ }

function desenharPilulas(cartoes) {
  if (!largo.matches) return;
  const atual = foco === GERAL ? GERAL : (cartoes.find((c) => c.nick === foco) ?? cartoes[0])?.nick;
  const pilula = (valor, ...filhos) => el('button', { type: 'button', class: 'pilula', 'aria-pressed': String(valor === atual), onclick: () => { foco = valor; try { globalThis.localStorage.setItem('pokehub-foco', valor); } catch { /* vale até fechar */ } desenharContas(); } }, ...filhos);
  $('pilulas').replaceChildren(
    ...cartoes.map((c) => pilula(c.nick, el('i', { class: `ponto ${classeDoStatus(c.status)}`, 'aria-hidden': 'true' }), el('span', { translate: 'no', texto: c.nick }), c.avisosNovos ? el('span', { class: 'conta-avisos', 'aria-label': `${c.avisosNovos} avisos novos`, texto: String(c.avisosNovos) }) : null)),
    ...(cartoes.length > 1 ? [pilula(GERAL, 'Visão geral')] : []),
  );
}

// As Lives moram na aba Jogo; na tela larga elas vão para a coluna do lado da conta, como no hub.
// APK no celular: enxuto (o PC mostra tudo).
const enxuto = noAndroid() && !noPc();
document.documentElement.classList.toggle('enxuto', enxuto);
// No celular o Reabastecer (a compra automática de poções e bolas) vem primeiro em Ajustes.
if (enxuto) $('t-ajustes').after($('bloco-reab'));

function arrumarLargura() {
  const lives = $('bloco-lives');
  if (enxuto && !largo.matches) $('lugar-lives-enxuto').append(lives);
  else if (largo.matches) $('coluna-lives').append(lives);
  else $('lugar-lives').after(lives);
  if (ctl && abaAtual === 'contas') desenharContas();
}
largo.addEventListener('change', arrumarLargura);

// ---------- telinha da conta (o visor creme do hub: o que está enfrentando e as últimas lutas) ----------

const relogioCurto = () => new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
function maisDoEvento(l) {
  const m = l.mais;
  if (!m) return null;
  if (l.classe === 'abate') return `+${inteiro(m.xp)} XP +${inteiro(m.ouro)} ouro${m.raro ? ' · item raro!' : ''}`;
  if (m.fechou) return 'a bola fechou';
  return [m.nivel != null ? `nv ${m.nivel}` : null, m.qualidade != null ? `q ${Number(m.qualidade).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}` : null].filter(Boolean).join(' ') || null;
}
// Ícone do pokémon (como no hub): o recorte da folha de ícones do jogo; sem lugar na folha, o sprite de reserva
// (PokeAPI); sem nenhum dos dois, a pokébola do próprio jogo. Desenhado pelo CSSOM (a política de conteúdo não
// deixa estilo escrito no HTML). A célula da folha tem sobra em volta: o zoom recorta o meio.
const BOLA_DO_JOGO = 'https://pokeidle.io/assets/site/assets/ui/ball-poke.png';
const ZOOM_ICONE = 1.3;
function icPk(nome, px = 22, classe = '') {
  const e = el('span', { class: `ic-pk${classe ? ` ${classe}` : ''}`, 'aria-hidden': 'true' });
  e.style.width = `${px}px`;
  e.style.height = `${px}px`;
  const d = nome && ctl ? ctl.icones.desenhoDoNome(nome) : null;
  if (d?.folha) {
    const f = d.folha;
    const k = (px * ZOOM_ICONE) / f.cell;
    const sobra = (px * (ZOOM_ICONE - 1)) / 2;
    e.style.backgroundImage = `url("${f.imagem}")`;
    e.style.backgroundSize = `${f.cols * f.cell * k}px ${f.rows * f.cell * k}px`;
    e.style.backgroundPosition = `${-(f.x * f.cell * k) - sobra}px ${-(f.y * f.cell * k) - sobra}px`;
  } else if (d?.reserva) {
    e.classList.add('ic-pk-reserva');
    e.style.backgroundImage = `url("${d.reserva}")`;
  } else {
    e.classList.add('ic-pk-bola');
    e.style.backgroundImage = `url("${BOLA_DO_JOGO}")`;
  }
  return e;
}

function telinhaDaConta(c) {
  const t = c.telinha ?? { feed: [] };
  const agora = Date.now();
  const caçando = c.noCentro ? 'No Centro Pokémon' : c.status === 'online' ? null : c.rotulo;
  return el('div', { class: `telinha${agora - (t.brilhoEm ?? 0) < 2500 ? ' brilho' : ''}`, 'data-telinha': c.nick },
    el('div', { class: 'telinha-topo' }, c.hunt ? el('span', { class: 'telinha-hunt', translate: 'no', texto: c.hunt.nome }) : el('span', { class: 'telinha-hunt', texto: 'sem hunt' }), el('span', { texto: relogioCurto() })),
    el('p', { class: 'telinha-rotulo', texto: caçando ?? 'caçando agora' }),
    el('div', { class: 'telinha-alvo-linha' },
      t.alvo ? icPk(t.alvo, 52, 'ic-alvo') : null,
      el('p', { class: 'telinha-alvo', translate: t.alvo ? 'no' : null, texto: t.alvo ?? (t.feed.length ? '—' : 'esperando a primeira luta') })),
    el('ol', { class: 'telinha-feed' }, ...t.feed.slice(0, 6).map((l) => {
      const seg = Math.max(0, Math.round((agora - l.em) / 1000));
      const mais = maisDoEvento(l);
      return el('li', { class: l.classe },
        el('span', { class: 'icone', 'aria-hidden': 'true', texto: l.icone }),
        el('span', { class: 'texto' }, l.pk ? icPk(l.pk, 22, 'ic-feed') : null, ...(l.pk && l.texto.startsWith(l.pk) ? [fixo(l.pk), l.texto.slice(l.pk.length)] : [l.texto]), mais ? el('span', { class: 'mais', texto: ` ${mais}` }) : null),
        el('span', { class: 'quando', texto: seg < 60 ? `${seg}s` : `${Math.floor(seg / 60)}min` }));
    })));
}
function atualizarTelinha(nick) {
  const velha = [...document.querySelectorAll('[data-telinha]')].find((x) => x.dataset.telinha === nick);
  const c = ctl?.cartoes().find((x) => x.nick === nick);
  if (velha && c) velha.replaceWith(telinhaDaConta(c));
}

const miniCard = (rotulo, ...filhos) => el('div', { class: 'mini-card' }, el('span', { class: 'mini-rotulo', texto: rotulo }), ...filhos);
const barrinha = (frac) => (Number.isFinite(frac) ? el('div', { class: 'barra' }, el('span', { 'data-pct': Math.round(frac * 100) })) : null);
function nivelLinha(n) { return el('span', { class: 'mini-nivel' }, el('small', { texto: 'Nv ' }), el('b', { texto: n != null ? inteiro(n) : '—' })); }
function duraTexto(x) {
  if (!x) return null;
  const h = x.horasRestantes;
  const dura = h == null ? null : h < 1 ? `dura ~${Math.max(1, Math.round(h * 60))} min` : `dura ~${Math.floor(h)} h ${String(Math.round((h % 1) * 60)).padStart(2, '0')}`;
  return [dura, x.gastoH ? `(${inteiro(Math.round(x.gastoH))}/h)` : null].filter(Boolean).join(' ') || null;
}

function cartaoDaConta(c) {
  const ligada = LIGADAS.has(c.status);
  const r = c.ritmo;
  const e = c.estoque;
  const pouco = (x) => (x?.horasRestantes != null && x.horasRestantes < 0.5 ? 'alerta' : null);
  const status = noJogo === c.nick ? 'tela do jogo aberta' : c.rotulo;
  const vipTexto = c.vip?.ativo ? (c.vip.permanente ? 'VIP' : c.vip.ate ? `VIP · ${Math.max(1, Math.ceil((c.vip.ate - Date.now()) / 86_400_000))} dias` : 'VIP') : null;
  const chips = [];
  for (const x of c.relogios?.slice(0, 3) ?? []) chips.push(chip(x.pronto || x.livre ? 'pronto' : null, ...textoDoRelogio(x)));
  if (c.reabLigado) chips.push(chip('discreto', 'reabastecer ligado'));
  if (c.semAbatesMin >= 10) chips.push(chip('alerta', `sem abates há ${c.semAbatesMin} min`));
  return el('li', { 'data-nick': c.nick, class: 'cartao' },
    el('div', { class: 'conta-painel' },
    el('div', { class: 'conta-topo' },
      el('i', { class: `ponto ${classeDoStatus(c.status)}`, 'aria-hidden': 'true' }),
      el('h3', { class: 'conta-nick', translate: 'no', texto: c.nick }),
      vipTexto ? el('span', { class: 'selo', texto: vipTexto }) : null,
      c.nick === principal() ? el('span', { class: 'selo discreto-selo', texto: 'principal' }) : null,
      c.avisosNovos ? el('button', { type: 'button', class: 'conta-avisos', title: 'Ver os avisos desta conta', onclick: () => verAvisosDaConta(c.nick) }, `${c.avisosNovos} aviso${c.avisosNovos === 1 ? '' : 's'}`) : null,
      el('span', { class: `conta-status ${classeDoStatus(c.status)}` }, status)),
    el('div', { class: 'mini-cards' },
      miniCard('Treinador', nivelLinha(c.nivel), barrinha(c.nivelPct)),
      miniCard(c.ativo?.nome ?? 'Pokémon', nivelLinha(c.ativo?.nivel), barrinha(c.ativo?.pct)),
      el('div', { class: 'mini-card moedas' },
        el('span', { class: 'moeda ouro' }, el('b', { texto: curto(c.ouro) }), r?.ouroH ? el('small', { class: 'ganho', texto: `+${curto(r.ouroH)}` }) : null),
        el('span', { class: 'moeda' }, el('small', { texto: 'gemas ' }), el('b', { texto: inteiro(c.gemas ?? 0) })),
        el('span', { class: 'moeda' }, el('small', { texto: 'diamantes ' }), el('b', { texto: inteiro(c.diamantes ?? 0) })))),
    telinhaDaConta(c),
    el('div', { class: 'botoes conta-botoes' },
      botao('Ver o jogo', () => verJogo(c.nick), { disabled: !!noJogo || SEM_RETOMAR.includes(c.status) }),
      ligada ? botao('Pausar', () => pausar(c.nick)) : botao('Conectar', () => retomar(c.nick), { disabled: SEM_RETOMAR.includes(c.status) || noJogo === c.nick }),
      botao('Onde caçar?', () => ondeCacarDaConta(c.nick), { class: 'ambar', disabled: c.status !== 'online' }),
      enxuto ? null : botao('Conta', () => abrirDetalhes(c.nick)),
      botao('Automações', () => abrirDetalhes(c.nick, 'automacoes'), { class: 'largo' }))),
    e?.temEstoque || c.msOnline ? el('div', { class: 'stats' },
      e?.temEstoque ? el('div', { class: `stat ${pouco(e.pocoes) ?? ''}`.trim() }, el('span', { class: 'mini-rotulo' }, e.pocaoNome ? fixo(e.pocaoNome) : 'Poções'), el('b', { texto: inteiro(e.pocoes?.qtd) }), el('small', { texto: duraTexto(e.pocoes) ?? '' })) : null,
      e?.temEstoque ? el('div', { class: `stat ${pouco(e.bolas) ?? ''}`.trim() }, el('span', { class: 'mini-rotulo' }, e.bolaNome ? fixo(e.bolaNome) : 'Bolas'), el('b', { texto: inteiro(e.bolas?.qtd) }), el('small', { texto: duraTexto(e.bolas) ?? '' })) : null,
      c.capturas?.total ? el('div', { class: 'stat' }, el('span', { class: 'mini-rotulo', texto: 'Capturas' }), el('b', { texto: inteiro(c.capturas.total) }), el('small', {}, ...comPontos([c.capturas.porH != null ? `${curto(c.capturas.porH)}/h` : null, c.capturas.shinies ? `${c.capturas.shinies} shiny` : null]))) : null,
      el('div', { class: 'stat' }, el('span', { class: 'mini-rotulo', texto: 'Online' }), el('b', { texto: c.status === 'online' ? duracao(c.msOnline) : '—' }), el('small', { texto: c.quedas ? `${c.quedas} queda${c.quedas === 1 ? '' : 's'}` : 'nesta abertura' }))) : null,
    r ? el('div', { class: 'numeros-h' },
      ...[['XP do treinador', r.xpTreinadorH], ['XP do pokémon', r.xpPokemonH], ['Ouro', r.ouroH], ['Abates', r.abatesH]].map(([rot, v]) =>
        el('div', {}, el('span', { class: 'mini-rotulo', texto: rot }), el('b', { texto: v != null ? inteiro(Math.round(v)) : '—' }), el('small', { texto: 'por hora' })))) : null,
    linhaDoRitmo(c.ritmoConta),
    c.huntMelhor ? el('p', { class: 'dica' },
      el('span', {}, 'Hunt melhor:', ' ', fixo(c.huntMelhor.nome), ' ', el('b', { class: 'ganho', texto: `+${c.huntMelhor.ganho}% XP/h` })),
      botao('Ver', () => abrirTrocaDeHunt(c.nick), { class: 'pequeno' })) : null,
    chips.length ? el('p', { class: 'chips' }, ...chips) : null,
    el('div', { class: 'botoes fim' }, botao('Trocar hunt', () => abrirTrocaDeHunt(c.nick), { class: 'discreto-btn', disabled: c.status !== 'online' }), botao('Remover', () => remover(c.nick), { class: 'discreto-btn' })),
  );
}

// Quando chegam o próximo nível do treinador e do pokémon e a próxima hunt (no ritmo e nos bônus de agora).
function linhaDoRitmo(r) {
  if (!r) return null;
  const t = [
    r.treinador != null ? `Próximo nível em ~${horasTexto(r.treinador)}` : null,
    r.pokemon != null && r.nomePokemon ? [fixo(r.nomePokemon), ' ', `nível ${inteiro(r.nivelPokemon)} em ~${horasTexto(r.pokemon)}`] : null,
    r.proximaHunt ? (r.proximaHunt.horas != null ? `Próxima hunt (nível ${inteiro(r.proximaHunt.nivel)}) em ~${horasTexto(r.proximaHunt.horas)}` : `Próxima hunt (nível ${inteiro(r.proximaHunt.nivel)}) quando subir de nível`) : null,
  ].filter(Boolean);
  return t.length ? el('p', { class: 'ritmo-conta' }, ...comPontos(t).flat()) : null;
}

// O número de avisos novos em cima da conta: abre a Atividade só com os avisos dela e zera o número.
let atividadeDe = null;
function verAvisosDaConta(nick) {
  atividadeDe = nick;
  mostrarAba('contas');
  $('bloco-atividade').open = true;
  ctl.extras.verConta(nick);
  desenharAtividade();
  $('bloco-atividade').scrollIntoView({ block: 'start' });
}

function ondeCacarDaConta(nick) {
  mostrarAba('cacar');
  const sel = $('cacar-conta');
  if ([...sel.options].some((o) => o.value === nick)) sel.value = nick;
  $('cacar-calcular').click();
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
  let calmas = cartoes.filter((c) => !precisaDeVoce(c)).sort((a, b) => (b.status === 'online') - (a.status === 'online'));
  // Tela larga (PC): como no hub, uma conta em foco (escolhida nas pílulas do topo) ou a Visão geral.
  desenharPilulas(cartoes);
  const geral = largo.matches && foco === GERAL;
  $('aba-contas').classList.toggle('geral', geral);
  if (largo.matches && !geral) {
    const f = cartoes.find((c) => c.nick === foco) ?? calmas[0] ?? cartoes[0];
    calmas = f ? [f] : [];
  }
  $('contas').replaceChildren(...calmas.map(cartaoDaConta));
  $('status-online').textContent = `${online}/${cartoes.length} online`;
  $('topo-contagem').textContent = `${cartoes.length}/${LIMITE}`;
  $('topo-adicionar').disabled = cartoes.length >= LIMITE;
  if (largo.matches && !geral) desenharLives();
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
  desenharObjetivos();
  $('passe-auto').checked = ctl.prefs.passe?.ligado === true;
  $('chocadeira-auto').checked = ctl.prefs.chocadeira?.ligado !== false;
  $('venda-npc-ligado').checked = ctl.prefs.vendaNpc?.ligado === true;
  if (document.activeElement !== $('venda-npc-nota')) $('venda-npc-nota').value = String(ctl.prefs.vendaNpc?.notaLimite ?? 3.5).replace('.', ',');
  $('jogo-contas').replaceChildren(...ctl.quadroDoJogo().map((q) => {
    const linhas = [];
    if (!q.temEstado) linhas.push(el('p', { class: 'jogo-linha discreto', texto: 'Esperando a conta conectar.' }));
    const p = q.passe;
    if (p) {
      const premio = p.hoje?.free?.length ? [' · ', 'hoje:', ' ', fixo(p.hoje.free.join(', '))] : [];
      linhas.push(el('p', { class: `jogo-linha${!p.jaPegouHoje && p.nivelOk !== false ? ' atencao' : ''}` }, el('strong', { texto: 'Passe: ' }),
        ...(p.nivelOk === false ? ['libera no nível 10'] : [`Dia ${p.degrau}`, ' ', p.jaPegouHoje ? 'resgatado' : 'para resgatar', ...premio])));
      if (p.nivelOk !== false && p.baus?.length) {
        const quando = (b) => (b.emDias === 0 ? 'hoje' : b.emDias === 1 ? 'amanhã' : `em ${inteiro(b.emDias)} dias`);
        linhas.push(el('p', { class: 'jogo-linha discreto' }, 'Próximos baús:', ' ', ...comPontos(p.baus.slice(0, 3).map((b) => `Dia ${inteiro(b.dia)} (${quando(b)})`))));
      }
      if (p.premium && p.premiumAte) {
        const ate = new Date(p.premiumAte).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
        linhas.push(el('p', { class: 'jogo-linha' }, el('strong', { texto: 'Passe Premium: ' }), ...comPontos([`até ${ate.replace(',', '')}`, `falta ${horasTexto((p.premiumAte - Date.now()) / 3_600_000)}`, p.premiumAteDia ? `cobre os resgates até o Dia ${inteiro(p.premiumAteDia)}` : null])));
      } else if (p.premiumVenceuEm) {
        linhas.push(el('p', { class: 'jogo-linha discreto' }, 'Passe Premium acabou em', ' ', new Date(p.premiumVenceuEm).toLocaleDateString('pt-BR'), ' ', '(renovar é no jogo)'));
      }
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

// Os bônus do PokeIdle nesta live: quais o saldo já paga (com o maior pacote de horas) e quando chega o próximo.
const NOME_BONUS = { xp: 'XP', captura: 'Captura', shiny: 'Shiny' };
function bonusDaLive(l) {
  if (!l.resgate?.length) return null;
  const tempo = (vezes) => horasTexto(((l.minutosDoBonus ?? 60) * vezes) / 60);
  return el('p', { class: 'chips' }, ...l.resgate.map((r) => {
    const nome = NOME_BONUS[r.tipo] ?? r.tipo;
    const ativo = r.ativoAte ? [' · ', `ativo até ${new Date(r.ativoAte).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`] : [];
    if (r.pronto) return chip('pronto', '✓ ', nome, ...(r.maiorPronto ? [' · ', `dá ${tempo(r.maiorPronto.vezes)}`] : []), ...ativo);
    return chip(r.ativoAte ? 'pronto' : null, nome, ' ', r.horas == null ? `faltam ${curto(r.custo - (l.saldo ?? 0))}` : `em ~${horasTexto(r.horas)}`, ...ativo);
  }), el('small', { class: 'discreto' }, ' ', 'O resgate é sempre você, no chat da live.'));
}

// Celular: as lives só continuam contando com o app minimizado se o Android deixar as telinhas numa janela
// de fundo ("Sobrepor a outros apps"). O app mostra se falta a permissão e abre a tela certa do Android.
async function desenharFundoDasLives(ligado) {
  if (!enxuto) return;
  const f = await ctl.lives.fundo();
  const box = $('lives-fundo');
  box.hidden = !ligado || !f?.disponivel;
  if (box.hidden) return;
  if (f.permitido) {
    box.replaceChildren('Contando com o app minimizado: ligado.', ' ', el('small', { class: 'discreto', texto: 'No Redmi (MIUI), deixe o PokeHubIdle "Sem restrições" na economia de bateria e com Início automático.' }));
  } else {
    box.replaceChildren('Para as lives continuarem contando com o app minimizado, permita "Sobrepor a outros apps" (as telinhas ficam numa janela de 2 pontos, invisível).', ' ',
      botao('Permitir', async () => { await ctl.lives.pedirFundo(); }, { class: 'pequeno principal' }));
  }
}

function desenharLives() {
  const r = ctl.lives.resumo();
  desenharFundoDasLives(r.ligado);
  const u = r.ultimoResgate;
  $('lives-resgate').hidden = !u;
  if (u) $('lives-resgate').replaceChildren('Último resgate:', ' ', `${inteiro(u.pts)} pontos em`, ' ', fixo(`${u.canal} (${u.plataforma === 'twitch' ? 'Twitch' : 'Kick'})`), ' · ', haQuanto(u.em));
  desenharPontos();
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
          : comPontos([l.saldo != null ? `saldo ${inteiro(l.saldo)}` : null, l.ganho ? `+${inteiro(l.ganho)} nesta abertura` : null, l.porH != null ? `${inteiro(l.porH)} pontos/h` : null, l.baus ? `${l.baus} baú${l.baus === 1 ? '' : 's'}` : null,
            l.meta?.falta != null ? (l.meta.falta === 0 ? 'meta batida' : `faltam ${curto(l.meta.falta)} para a meta`) : null])].flat();
    if (!situacao.length) situacao.push('sem live oficial livre agora');
    const estrela = l.tocando ? botao(l.sub ? '★ sou sub' : '☆ sou sub?', async () => { await ctl.lives.marcarSub(l.plataforma, l.tocando, !l.sub); desenharLives(); }, { class: `pequeno sub${l.sub ? ' ligado' : ''}`, title: 'Canais em que você é inscrito vêm primeiro no Automático' }) : null;
    return el('li', {},
      el('div', { class: 'regra-topo' }, el('strong', { translate: 'no', texto: `${nomes[l.plataforma]} ${n}` }), el('span', { class: 'discreto' }, ...(l.tocando ? ['tocando', ' ', fixo(l.tocando)] : [])), estrela),
      el('div', { class: 'regra-campos' }, el('label', {}, 'Live', sel), el('label', {}, 'Qualidade', qual)),
      el('p', { class: 'discreto' }, ...situacao),
      bonusDaLive(l),
    );
  }));
}

// Pontos por dia (7, 30 ou 90 dias), por canal, com a meta de cada um (o mesmo do hub).
let pontosDias = 30;
const haQuanto = (t) => { const m = Math.max(0, Math.round((Date.now() - t) / 60_000)); return m < 60 ? `há ${m} min` : m < 2880 ? `há ${Math.round(m / 60)} h` : `há ${Math.round(m / 1440)} dias`; };
function desenharPontos() {
  if (!$('bloco-pontos').open) return;
  const r = ctl.lives.pontos({ dias: pontosDias, plataforma: $('pontos-plataforma').value });
  $('pontos-dias').querySelectorAll('[data-dias]').forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.dias) === pontosDias)));
  $('pontos-totais').replaceChildren(...visor([
    ['Total', curto(r.total), r.total ? 'ganho' : null],
    ['Média por dia', curto(r.media)],
    ['Melhor dia', r.melhor ? `${curto(r.melhor.pts)} (${r.melhor.dia.slice(8, 10)}/${r.melhor.dia.slice(5, 7)})` : '—'],
  ]).childNodes);
  const max = Math.max(1, ...r.dias.map((d) => d.pts));
  $('pontos-barras').replaceChildren(...r.dias.map((d) => { const b = el('i', { class: d.pts ? null : 'zero', title: `${d.dia}: ${inteiro(d.pts)}` }); b.style.height = `${Math.max(2, Math.round((d.pts / max) * 100))}%`; return b; }));
  $('pontos-canais').replaceChildren(...(r.porCanal.length ? r.porCanal.map((c) => {
    const m = c.meta;
    const metaTexto = !m ? null : m.falta == null ? `meta ${curto(m.meta)}` : m.falta === 0 ? `meta ${curto(m.meta)} batida` : m.dias != null ? `meta ${curto(m.meta)}: faltam ${curto(m.falta)} (~${Math.ceil(m.dias)} dias)` : `meta ${curto(m.meta)}: faltam ${curto(m.falta)}`;
    const campo = el('input', { type: 'text', inputmode: 'numeric', placeholder: 'meta', value: m?.meta ? String(m.meta) : '', 'aria-label': `Meta de pontos em ${c.nome}`, class: 'meta-campo' });
    campo.addEventListener('change', async () => { await ctl.lives.definirMeta(c.canal, lerNumero(campo.value)); desenharPontos(); desenharLives(); });
    return el('li', { class: 'pontos-canal' },
      el('span', {}, el('b', {}, fixo(c.nome)), ' · ', fixo(c.plataforma === 'twitch' ? 'Twitch' : 'Kick')),
      el('span', {}, ...comPontos([`+${curto(c.pts)}`, c.plataforma === 'twitch' && c.baus ? `${inteiro(c.baus)} baús` : null, c.saldo != null ? `saldo ${curto(c.saldo)}` : null, metaTexto])),
      m?.pct != null ? el('span', { class: 'barra-meta' }, largura(el('i'), m.pct)) : null,
      el('label', { class: 'linha' }, 'Meta de pontos', ' ', campo));
  }) : [el('li', { class: 'discreto', texto: 'Nenhum ponto anotado no período ainda.' })]));
}

// ---------- só no PC: Monitor, relatório flutuante e atalhos (como no hub) ----------
let flutuanteLigado = false;
async function desenharMonitor() {
  if (!noPc()) return;
  let m = null;
  try { m = await pc.monitor(); } catch { m = null; }
  if (!m?.disponivel) return;
  $('status-memoria').hidden = false;
  $('status-memoria').textContent = `CPU ${m.total.cpu.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · ${inteiro(m.total.mb)} MB`;
  $('status-memoria').title = m.partes.map((x) => `${x.nome}: ${x.cpu.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · ${inteiro(x.mb)} MB`).join('\n');
  if ($('bloco-pc').open) $('monitor-partes').replaceChildren(...visor(m.partes.filter((x) => x.mb > 0).map((x) => [x.nome, `${x.cpu.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · ${inteiro(x.mb)} MB`])).childNodes);
  if (flutuanteLigado) mandarFlutuante(m);
}
function mandarFlutuante(m = null) {
  const cartoes = ctl?.cartoes() ?? [];
  const linhas = [{ texto: `PokeHubIdle · ${cartoes.filter((c) => c.status === 'online').length}/${cartoes.length} online`, classe: 'titulo' }];
  for (const c of cartoes) {
    const r = c.ritmo;
    linhas.push({ texto: `${c.nick}: ${c.status === 'online' ? `${curto(r?.xpTreinadorH)} XP/h · ${curto(r?.ouroH)} ouro/h` : c.rotulo}`, classe: c.status === 'online' && !(c.semAbatesMin >= 10) ? null : 'alerta' });
  }
  const shiny = cartoes.reduce((t, c) => t + (c.capturas?.shinies ?? 0), 0);
  const hoje = ctl?.lives.resumo().hoje ?? 0;
  linhas.push({ texto: `Shiny nesta abertura: ${shiny} · pontos de hoje: ${curto(hoje)}`, classe: 'discreto' });
  if (m?.total) linhas.push({ texto: `CPU ${m.total.cpu.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% · ${inteiro(m.total.mb)} MB`, classe: 'discreto' });
  pc.flutuanteDados(linhas).catch(() => {});
}
async function ligarFlutuante(sim) {
  try { const r = await pc.flutuante(sim); flutuanteLigado = !!r.ligado; } catch { flutuanteLigado = false; }
  $('flutuante-ligado').checked = flutuanteLigado;
  if (flutuanteLigado) mandarFlutuante();
}

const ATALHOS = [
  ['Ctrl 1 a 4', 'A conta daquela posição'],
  ['Ctrl G', 'Visão geral das contas'],
  ['Ctrl J', 'Ver o jogo da conta em foco'],
  ['Ctrl H', 'Onde caçar'],
  ['Ctrl K', 'Detalhes da conta em foco'],
  ['Ctrl L', 'Atividade'],
  ['F1', 'Esta lista'],
];
function contaEmFoco() {
  const nicks = [...(ctl?.hub.sessoes.keys() ?? [])];
  return foco && foco !== GERAL && nicks.includes(foco) ? foco : nicks[0] ?? null;
}
function verAtalhos() {
  $('atalhos-lista').replaceChildren(...ATALHOS.map(([t, o]) => el('li', {}, el('b', { translate: 'no', texto: t }), ' · ', o)));
  if (!$('dialogo-atalhos').open) $('dialogo-atalhos').showModal();
}
document.addEventListener('keydown', (ev) => {
  if (!ctl || ev.altKey || ev.metaKey) return;
  if (ev.key === 'F1') { ev.preventDefault(); verAtalhos(); return; }
  if (!ev.ctrlKey || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '')) return;
  const k = ev.key.toLowerCase();
  const nicks = [...ctl.hub.sessoes.keys()];
  if (/^[1-4]$/.test(k)) {
    const n = nicks[Number(k) - 1];
    if (!n) return;
    ev.preventDefault();
    foco = n;
    try { globalThis.localStorage.setItem('pokehub-foco', n); } catch { /* vale até fechar */ }
    mostrarAba('contas');
    desenharContas();
    return;
  }
  const acao = {
    g: () => { foco = GERAL; mostrarAba('contas'); desenharContas(); },
    j: () => { const n = contaEmFoco(); if (n) verJogo(n); },
    h: () => mostrarAba('cacar'),
    k: () => { const n = contaEmFoco(); if (n) abrirDetalhes(n); },
    l: () => { mostrarAba('contas'); $('bloco-atividade').open = true; desenharAtividade(); $('bloco-atividade').scrollIntoView({ block: 'start' }); },
  }[k];
  if (acao) { ev.preventDefault(); acao(); }
});

// Rodapé do PC: a memória das janelas de live (no celular não há número separado).
async function desenharMemoriaDasLives() {
  if (!largo.matches) return;
  let m = null;
  try { m = await livesNativas.memoria?.(); } catch { m = null; }
  const ok = m?.disponivel && m.lugares > 0;
  $('status-memoria').hidden = !ok;
  if (ok) $('status-memoria').textContent = comPontos([m.twitch ? `Twitch ${inteiro(m.twitch)} MB` : null, m.kick ? `Kick ${inteiro(m.kick)} MB` : null]).join('') || `Lives ${inteiro(m.twitch + m.kick)} MB`;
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
      : [icPk(x.nome, 22, 'ic-lista'), fixo(x.nome), x.nivel ? ` nv ${x.nivel}` : '', x.tipo === 'ovo' ? ' (ovo)' : '']),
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
  desenharPokemonDoMercado();
}

// ---------- Pokémon à venda, Precificar meus pokémon e Tendências (o mesmo do hub) ----------

const hhmm = (t) => (t ? new Date(t).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '—');
const nota2 = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—');
const filtroDaVitrine = () => ({ moeda: $('vit-moeda').value, soShiny: $('vit-shiny').checked, notaMin: $('vit-nota').value.trim(), outland: $('vit-outland').value });

function desenharVitrine() {
  if (!$('bloco-vitrine').open) return;
  const v = ctl.pk.vitrine(200);
  const termo = $('vit-busca').value.trim().toLowerCase();
  if (termo) v.lista = v.lista.filter((x) => `${x.nome ?? ''} ${x.vendedor ?? ''}`.toLowerCase().includes(termo));
  v.lista = v.lista.slice(0, 60);
  preencherContas($('vit-conta'));
  const r = v.resumo;
  const partes = !v.ligado ? ['Ligue "Ler os preços sozinho" em Preços para a vitrine andar.']
    : r.emAndamento ? [`Lendo a página ${r.pagina}${r.paginas ? ` de ${r.paginas}` : ''}`, `${inteiro(r.lidos)} anúncios guardados`]
      : r.ultimaCompleta ? [`Última leitura completa às ${hhmm(r.ultimaCompleta.em)}`, `${inteiro(r.ultimaCompleta.anuncios)} anúncios`, r.proximaEm ? `próxima às ${hhmm(r.proximaEm)}` : null]
        : ['A vitrine ainda não foi lida.'];
  $('vit-estado').replaceChildren(...comPontos(partes), ...(v.motivo ? [' · ', `parado: ${v.motivo}`] : []));
  $('vit-lista').replaceChildren(...(v.lista.length ? v.lista.map((x) => {
    const moeda = x.moeda === 'orb' ? 'gemas' : 'ouro';
    const final = x.final ? (x.jaFinal ? `nota ${nota2(x.notaAtual)} (já é a forma final)` : `nota ${nota2(x.notaAtual)} → ${nota2(x.final.nota)} como `) : `nota ${nota2(x.notaAtual)}`;
    const mercado = x.mercado
      ? [`média ${curto(x.mercado.valor)}`, el('span', { class: x.ganho > 0 ? 'ganho' : 'perda' }, `${x.ganho > 0 ? '+' : ''}${curto(x.ganho)} na revenda`), x.mercado.poucas ? 'poucas vendas parecidas' : null]
      : [x.filaPos != null ? `preço na fila (${x.filaPos + 1}º)` : 'sem preço de mercado ainda'];
    return el('li', { class: 'oferta' },
      el('div', { class: 'oferta-texto' },
        el('div', { class: 'oferta-topo' }, icPk(x.nome, 32), el('b', {}, x.shiny ? 'Shiny ' : '', fixo(x.nome ?? `#${x.speciesId}`)), x.nivel ? ` nível ${x.nivel}` : '', x.outland ? el('span', { class: 'veredito', texto: 'Outland' }) : null, x.daCasa ? el('span', { class: 'veredito', texto: 'conta sua' }) : null),
        el('p', {}, final, x.final && !x.jaFinal ? fixo(x.final.nome) : ''),
        el('p', {}, ...comPontos([`${curto(x.preco)} ${moeda}`, ...mercado]))),
      botao('Comprar', () => comprarDaVitrine(x), { class: 'principal', disabled: x.daCasa || (x.moeda === 'orb' && !ctl.mercado.gemas) }),
    );
  }) : [el('li', { class: 'discreto', texto: v.ligado ? 'Nenhum anúncio lido com esse filtro ainda.' : 'Nada lido ainda.' })]));
}

function comprarDaVitrine(x) {
  const nick = $('vit-conta').value;
  if (!nick) { avisar('Escolha a conta que vai comprar.', 4000); return; }
  if (!confirmar(`Comprar ${x.shiny ? 'Shiny ' : ''}${x.nome ?? 'pokémon'} nível ${x.nivel ?? '?'} por ${inteiro(x.preco)} ${moedaTexto(x.moeda)} na conta ${nick}?`)) return;
  const r = ctl.pk.comprarAnuncio(nick, x.id);
  avisar(r.ok ? `Compra enviada: ${r.descricao}. O resultado aparece em Compras feitas pelo app.` : `Não comprou: ${r.motivo}.`, 6000);
  desenharCompras();
}

function desenharAlertaVitrine() {
  const a = ctl.pk.alerta;
  $('vit-aviso-ligado').checked = a.ligado;
  $('vit-aviso-ouro').value = a.ganhoOuro ?? '';
  $('vit-aviso-gemas').value = a.ganhoGemas ?? '';
  $('vit-aviso-nota').value = a.notaFinal != null ? String(a.notaFinal).replace('.', ',') : '';
}
async function salvarAlertaVitrine() {
  const num = (id) => { const t = $(id).value.trim().replace(',', '.'); return t === '' ? null : Number(t.replace(/[^\d.]/g, '')); };
  await ctl.pk.salvarAlerta({ ligado: $('vit-aviso-ligado').checked, ganhoOuro: num('vit-aviso-ouro'), ganhoGemas: num('vit-aviso-gemas'), notaFinal: num('vit-aviso-nota') });
  desenharAlertaVitrine();
  avisar('Aviso da vitrine salvo.', 3000);
}

function lerVitrineAgora() {
  const r = ctl.pk.lerVitrine(filtroDaVitrine());
  if (!r.ok) avisar(`Não leu: ${r.motivo}.`, 5000);
  desenharVitrine();
}

function linhaDaMoeda(b, moeda) {
  if (!b) return null;
  const nome = moeda === 'orb' ? 'gemas' : 'ouro';
  const s = b.sugestao;
  return el('p', {}, ...comPontos([
    `${nome}: anuncie por ${curto(s?.sugerido.preco ?? b.valor)}`,
    `você recebe ${curto(s?.sugerido.liquido ?? b.liquido)}`,
    `faixa ${curto(b.faixa?.[0])} a ${curto(b.faixa?.[1])}`,
    s ? `rápido ${curto(s.rapido.preco)}` : null,
    b.comExtras != null ? `com os extras ${curto(b.comExtras)}` : null,
    b.poucas ? 'poucas vendas parecidas' : null,
  ]));
}

function desenharMeusPk() {
  if (!$('bloco-meus-pk').open) return;
  preencherContas($('mpk-conta'));
  const nick = $('mpk-conta').value;
  if (!nick) { $('mpk-estado').textContent = 'Nenhuma conta no app.'; $('mpk-lista').replaceChildren(); return; }
  const r = ctl.pk.precificarConta(nick);
  if (!r.ok) { $('mpk-estado').textContent = r.erro; $('mpk-lista').replaceChildren(); return; }
  const fora = [r.fora.nivel ? `${r.fora.nivel} abaixo do nível 50` : null, r.fora.nota ? `${r.fora.nota} com nota abaixo de 3,5` : null, r.fora.lendario ? `${r.fora.lendario} lendários` : null].filter(Boolean);
  $('mpk-estado').replaceChildren(...comPontos([`${inteiro(r.total)} pokémon avaliáveis`, r.fila ? `${inteiro(r.fila)} preços na fila` : null, r.ligado ? null : 'ligue "Ler os preços sozinho" para buscar os preços']), ...(fora.length ? [' · fora: ', ...comPontos(fora)] : []));
  $('mpk-lista').replaceChildren(...(r.linhas.length ? r.linhas.map((x) => el('li', { class: 'oferta' },
    el('div', { class: 'oferta-texto' },
      el('div', { class: 'oferta-topo' }, icPk(x.nome, 32), el('b', {}, x.shiny ? 'Shiny ' : '', fixo(x.nome)), ` nível ${x.nivel ?? '?'}`, ' · ', `nota ${nota2(x.nota)}`, x.papel ? el('span', { class: 'veredito', texto: { ativo: 'ativo', equipe: 'na equipe', colecao: 'na Coleção: destrave no jogo antes de anunciar' }[x.papel] }) : null, x.raridade ? el('span', { class: 'veredito', texto: `top ${x.raridade.topPct}% da nota` }) : null),
      ...(x.gold || x.orb ? [linhaDaMoeda(x.gold, 'gold'), linhaDaMoeda(x.orb, 'orb')] : [el('p', { class: 'discreto' }, x.filaPos != null ? `preço na fila (${x.filaPos + 1}º)` : x.precoLido ? 'sem vendas parecidas nos últimos 30 dias' : 'preço ainda não lido')]),
      x.evolucao ? el('p', { class: 'ganho' }, 'Evoluir para ', fixo(x.evolucao.nome), ' ', `vale +${curto(x.evolucao.lucro)}`, ...(x.evolucao.pedra ? [' · ', 'pedra:', ' ', fixo(x.evolucao.pedra)] : [])) : null),
  )) : [el('li', { class: 'discreto', texto: 'Nenhum pokémon desta conta entra na avaliação.' })]));
}

// A linha das últimas 4 semanas (da mais antiga para a mais nova): o preço típico de pokémon de nota parecida.
function linhaDasSemanas(semanas = []) {
  const pts = semanas.map((x, i) => ({ i, p: x.preco })).filter((x) => x.p != null);
  const titulo = semanas.map((x) => `${x.ate === 0 ? 'esta semana' : `até ${x.ate} dias`}: ${x.preco == null ? 'sem vendas' : curto(x.preco)}`).join(' · ');
  if (pts.length < 2) return el('span', { class: 'discreto', title: titulo, texto: '—' });
  const NS = 'http://www.w3.org/2000/svg';
  const min = Math.min(...pts.map((x) => x.p));
  const max = Math.max(...pts.map((x) => x.p));
  const y = (p) => (max === min ? 9 : 16 - ((p - min) / (max - min)) * 14);
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 64 18');
  svg.setAttribute('width', '64');
  svg.setAttribute('height', '18');
  svg.setAttribute('class', 'semanas');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', titulo);
  const linha = document.createElementNS(NS, 'polyline');
  linha.setAttribute('points', pts.map((x) => `${4 + x.i * 18.7},${y(x.p).toFixed(1)}`).join(' '));
  svg.append(linha);
  for (const x of pts) {
    const c = document.createElementNS(NS, 'circle');
    c.setAttribute('cx', String(4 + x.i * 18.7));
    c.setAttribute('cy', y(x.p).toFixed(1));
    c.setAttribute('r', '2');
    svg.append(c);
  }
  return svg;
}

function desenharTendencias() {
  if (!$('bloco-tendencias').open) return;
  const r = ctl.pk.tendencias($('tend-moeda').value);
  $('tend-estado').replaceChildren(...comPontos([`${inteiro(r.especiesLidas)} espécies lidas`, r.ligado ? null : 'ligue "Ler os preços sozinho" para ler mais']));
  const cab = el('tr', {}, ...['Pokémon', 'Vendas/dia', 'Preço típico', 'Tendência', '4 semanas'].map((t) => el('th', { texto: t })));
  const linhas = r.linhas.slice(0, 60).map((x) => {
    const v = x.variacao;
    const tend = v == null ? 'poucas vendas' : Math.abs(v) < 3 ? 'estável' : `${v > 0 ? '▲' : '▼'} ${Math.abs(v).toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`;
    return el('tr', {},
      el('td', {}, icPk(x.nome, 22, 'ic-lista'), x.shiny ? 'Shiny ' : '', fixo(x.nome)),
      el('td', { texto: x.porDia == null ? '—' : x.porDia.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) }),
      el('td', { texto: curto(x.tipico) }),
      el('td', { class: v == null ? 'discreto' : v >= 3 ? 'ganho' : v <= -3 ? 'perda' : '' }, tend),
      el('td', { class: 'td-semanas' }, linhaDasSemanas(x.semanas)));
  });
  $('tend-tabela').replaceChildren(el('thead', {}, cab), el('tbody', {}, ...(linhas.length ? linhas : [el('tr', {}, el('td', { colspan: '5', class: 'discreto', texto: 'Nenhuma espécie lida ainda.' }))])));
}

function desenharPokemonDoMercado() { desenharVitrine(); desenharMeusPk(); desenharTendencias(); }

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
  desenharLucroEComparar(ex);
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

function abrirDetalhes(nick, parte = null) {
  contaAberta = nick;
  $('conta-titulo').textContent = nick;
  $('auto-estado').textContent = '';
  desenharDetalhes();
  desenharChances();
  desenharAutomacoes();
  desenharHistorico();
  desenharMeta();
  desenharResgates();
  const d = $('dialogo-conta');
  if (!d.open) d.showModal();
  if (parte === 'automacoes') $('auto-vip').scrollIntoView({ block: 'start' });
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
    new Date(c.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }), ' · ', icPk(c.nome, 22, 'ic-lista'), fixo(c.nome ?? 'Pokémon'), c.nivel != null ? ` nv ${c.nivel}` : '', c.shiny ? ' ✦' : '')));
  const hm = d.huntMelhor;
  $('conta-hunt-melhor').hidden = !hm;
  if (hm) $('conta-hunt-melhor').replaceChildren(el('span', {}, 'Hunt melhor:', ' ', fixo(hm.nome), ' ', el('b', { class: 'ganho', texto: `+${hm.ganho}% XP/h` })), botao('Trocar', () => { $('dialogo-conta').close(); abrirTrocaDeHunt(contaAberta); }, { class: 'pequeno' }));
  desenharAusencia();
  desenharInicial(d.inicial);
  desenharBolsa();
  desenharPlano(d.painel);
}

// Largura de barra pelo CSSOM (a política de conteúdo do app não deixa estilo escrito no HTML).
const largura = (e, f) => { e.style.width = `${(Math.max(0, Math.min(1, f)) * 100).toFixed(1)}%`; return e; };

// Bolsa: cada item no melhor destino (NPC ou Mercado), e o loot desta abertura.
function desenharBolsa() {
  if (!contaAberta || !$('bloco-bolsa').open) return;
  const r = ctl.extras.bolsa(contaAberta);
  if (!r.ok) { $('bolsa-lista').replaceChildren(el('li', { class: 'discreto', texto: r.motivo })); return; }
  const b = r.bolsa ?? { itens: [], total: 0, totalGemas: 0 };
  const l = r.loot ?? { itens: [], totalH: null };
  const lucro = r.lucroH != null && l.totalH != null ? r.lucroH + l.totalH : null;
  $('bolsa-totais').replaceChildren(...visor([
    ['Bolsa no melhor destino', curto(b.total), 'ganho'],
    ['Ou em gemas', inteiro(b.totalGemas)],
    ['Loot por hora', l.totalH != null ? curto(l.totalH) : '—'],
    ['Lucro com o loot', lucro != null ? `${curto(lucro)}/h` : '—', lucro > 0 ? 'ganho' : null],
  ]).childNodes);
  const destino = (x) => (x.melhor === 'mercado' ? ['mercado', ...(x.ganhoMercado != null ? [` (+${curto(x.ganhoMercado)} cada)`] : [])] : x.melhor === 'npc' ? ['NPC'] : ['—']);
  $('bolsa-lista').replaceChildren(...(b.itens.length ? b.itens.map((x) => el('li', {},
    el('b', {}, fixo(x.nome)), ` · ${inteiro(x.qtd)}`, ' · ', ...comPontos([`NPC ${x.npc != null ? curto(x.npc) : '—'}`, `mercado ${x.mercadoOuro != null ? curto(x.mercadoOuro) : '—'}`]), ' · ', 'melhor:', ' ', ...destino(x), ...(x.total != null ? [' · ', `total ${curto(x.total)}`] : [])))
    : [el('li', { class: 'discreto', texto: r.lidoEm ? 'Nada na bolsa com preço conhecido.' : 'Ligue "Ler os preços sozinho" no Mercado para ver os preços.' })]));
  $('bolsa-loot').replaceChildren(...(l.itens.length ? l.itens.map((x) => el('li', {}, el('b', {}, fixo(x.nome)), ` · ${inteiro(x.qtd)}`, ' · ', ...comPontos([x.porHora != null ? `${x.porHora.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}/h` : null, x.totalH != null ? `${curto(x.totalH)} de ouro/h` : null])))
    : [el('li', { class: 'discreto', texto: 'Ainda não caiu loot com preço conhecido nesta abertura.' })]));
}

// Habilidades do Inicial: os abates até o Ao2 e o TM (só contam com o inicial caçando).
function desenharInicial(ini) {
  const box = $('conta-inicial');
  box.hidden = !ini;
  if (!ini) return;
  if (!ini.temCampo) { box.replaceChildren(el('h3', { texto: 'Habilidades do Inicial' }), el('p', { class: 'discreto', texto: 'O jogo ainda não mandou os abates do inicial desta conta.' })); return; }
  let antes = 0;
  const trechos = ini.marcos.map((m) => {
    const p = Math.max(0, Math.min(1, (ini.abates - antes) / Math.max(1, m.abates - antes)));
    antes = m.abates;
    return el('div', { class: `inicial-trecho${m.ok ? ' ok' : ''}` },
      el('span', { class: 'barra' }, largura(el('i'), p)),
      el('span', {}, el('b', {}, fixo(m.nome)), ' ', m.ok ? 'liberado' : `${inteiro(m.abates)} abates`));
  });
  const falta = ini.proximo
    ? [`Faltam ${inteiro(ini.proximo.falta)} abates para o`, ' ', fixo(ini.proximo.nome), ...(ini.horas != null ? [' · ', `~${horasTexto(ini.horas)} no ritmo de agora`] : ini.ativo ? [] : [' · ', 'só contam os abates com o inicial caçando'])]
    : ['Todas as habilidades liberadas.'];
  box.replaceChildren(
    el('h3', { texto: 'Habilidades do Inicial' }),
    el('p', {}, ini.nome ? fixo(ini.nome) : 'Inicial', ' · ', `${inteiro(ini.abates)} abates`),
    el('div', { class: 'inicial-trilha' }, ...trechos),
    el('p', { class: 'discreto' }, ...falta),
    el('p', { class: 'discreto', texto: 'Ao2: cada golpe do inicial acerta o alvo e mais 1 selvagem colado nele, em toda caça menos na Outland. TM: o golpe TM do tipo principal da espécie, com metade do dano de um Z-Move, que vale em toda luta. Contam os selvagens que o inicial derruba sendo o pokémon ativo.' }));
}

// Planejar nível (o mesmo do hub): quanto falta e quando chega, no ritmo e nos bônus de agora.
let planoDe = null;
let planoTimer = null;
const quandoChega = (ms) => new Date(ms).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(',', '');
function textoDoPlano(r) {
  if (!r) return '';
  if (r.erro) return r.erro;
  if (r.xpFalta === 0) return 'já chegou nesse nível';
  if (r.horas == null) return `faltam ${inteiro(r.xpFalta)} XP · medindo o ritmo (uns 2 min de conta online)`;
  const fins = r.trechos?.length && Math.abs(r.horas - r.horasRitmoAtual) > 0.01 ? ` · já conta o fim de ${r.trechos.map((t) => t.nome).join(', ')} (sem isso: ~${horasTexto(r.horasRitmoAtual)})` : '';
  return `faltam ${inteiro(r.xpFalta)} XP · ~${horasTexto(r.horas)} (${quandoChega(r.chegaEm)})${fins}`;
}
function desenharPlano(painel) {
  if (planoDe !== contaAberta && painel) {
    // Primeira vez nesta conta: sugere o próximo nível redondo de 10 (você muda à vontade).
    const sugestao = (n) => (n ? String(Math.ceil((n + 1) / 10) * 10) : '');
    $('plano-treinador').value = sugestao(painel.treinador?.nivel);
    $('plano-pokemon').value = sugestao(painel.pokemon?.nivel);
    planoDe = contaAberta;
  }
  calcularPlano();
}
function calcularPlano() {
  if (!contaAberta) return;
  const r = ctl.extras.planejar(contaAberta, { alvoTreinador: lerNumero($('plano-treinador').value) || null, alvoPokemon: lerNumero($('plano-pokemon').value) || null });
  if (!r.ok) { $('plano-r-treinador').textContent = r.erro ?? ''; $('plano-r-pokemon').textContent = ''; $('plano-equipe').hidden = true; return; }
  $('plano-r-treinador').replaceChildren('Treinador', ': ', textoDoPlano(r.treinador));
  $('plano-nome-pokemon').replaceChildren(r.nomePokemon ? fixo(r.nomePokemon) : 'Pokémon');
  $('plano-r-pokemon').replaceChildren(...(r.pokemon ? [r.nomePokemon ? fixo(r.nomePokemon) : 'Pokémon', ': ', textoDoPlano(r.pokemon)] : ['nenhum pokémon ativo']));
  const pct = lerNumero($('plano-boost').value);
  const umBoost = (p, nome) => { const h = p?.horas != null && p.xpFalta ? horasComBoost(p.horas, p.mult, pct) : null; return h == null ? null : `${nome} ~${horasTexto(h)} (em vez de ~${horasTexto(p.horas)})`; };
  const boost = pct > 0 ? [umBoost(r.treinador, 'treinador'), umBoost(r.pokemon, 'pokémon')].filter(Boolean) : [];
  $('plano-r-boost').replaceChildren(...(pct > 0 ? (boost.length ? comPontos([...boost, r.fonte === 'abates' ? null : 'aproximado: sem o ritmo por abates']) : ['medindo o ritmo']) : ['diga o tamanho do boost para ver quanto encurta']));
  $('plano-nota').textContent = r.fonte === 'abates'
    ? 'Ritmo: abates por hora medidos nesta abertura × XP do abate na hunt × bônus de agora. Quando um bônus acaba (evento, lives, boosts), a conta já desconta dali em diante.'
    : r.fonte === 'medido' ? 'Ritmo: XP por hora medido nesta abertura do app.' : 'Sem ritmo medido ainda.';
  const eq = Array.isArray(r.equipe) ? r.equipe : [];
  $('plano-equipe').hidden = !eq.length;
  $('plano-equipe-lista').replaceChildren(...eq.map((m) => {
    const fatia = m.naCasa ? 'na casa' : `${Math.round(m.fatia * 100)}%${m.item ? ' com o Exp. Share' : ''}`;
    const quando = m.naCasa ? 'leva a fatia da casa (25% a 100%), não a da equipe'
      : m.plano?.horas != null ? `+${inteiro(m.xpH)} XP/h · nível ${inteiro(m.nivel + 1)} em ~${horasTexto(m.plano.horas)}` : 'medindo o ritmo';
    return el('li', {}, el('b', {}, fixo(m.nome ?? 'Pokémon')), ' ', `nível ${inteiro(m.nivel)}`, ' · ', fatia, ' · ', ...(m.plano?.horas != null && !m.naCasa ? [`+${inteiro(m.xpH)} XP/h`, ' · ', `nível ${inteiro(m.nivel + 1)} em ~${horasTexto(m.plano.horas)}`] : [quando]));
  }));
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

const LINK_INDICACAO = 'https://pokeidle.io/?ref=HAJ4EJQ';
// Copiar para a área de transferência; se o aparelho não deixar, mostra o texto para copiar na mão.
async function copiar(texto, ok) {
  try { await globalThis.navigator.clipboard.writeText(texto); $('apoie-estado').textContent = ok; } catch { $('apoie-estado').replaceChildren('Não deu para copiar sozinho. Copie daqui:', ' ', el('span', { translate: 'no', class: 'apoie-chave', texto })); }
}

// ---------- Meus pokémons para farm (o mesmo ranking do hub) ----------
const TIPO_PT = { NORMAL: 'Normal', FIRE: 'Fogo', WATER: 'Água', GRASS: 'Planta', ELECTRIC: 'Elétrico', ICE: 'Gelo', FIGHTING: 'Lutador', POISON: 'Venenoso', GROUND: 'Terrestre', FLYING: 'Voador', PSYCHIC: 'Psíquico', BUG: 'Inseto', ROCK: 'Pedra', GHOST: 'Fantasma', DRAGON: 'Dragão', DARK: 'Sombrio', STEEL: 'Aço', FAIRY: 'Fada' };
let farmDados = null;
async function calcularFarm() {
  const nick = $('cacar-conta').value;
  if (!nick) { $('farm-estado').textContent = 'Nenhuma conta no app.'; return; }
  const bt = $('farm-calcular');
  bt.disabled = true;
  $('farm-estado').textContent = 'Calculando a melhor hunt de cada pokémon…';
  $('farm-lista').replaceChildren();
  const r = await ctl.extras.ranking(nick, (feitos, total) => { if (total) $('farm-estado').textContent = `Calculando ${Math.min(feitos + 1, total)} de ${total} pokémon…`; });
  bt.disabled = false;
  farmDados = { ...r, nick };
  desenharFarm();
}
function desenharFarm() {
  const r = farmDados;
  if (!r) return;
  if (!r.ok) { $('farm-estado').textContent = r.erro ?? 'Não deu para calcular agora.'; return; }
  const ordem = $('farm-ordem').value;
  const sel = $('farm-tipo');
  const tipos = [...new Set(r.linhas.flatMap((l) => l.tipos))].sort((a, b) => (TIPO_PT[a] ?? a).localeCompare(TIPO_PT[b] ?? b));
  const escolhido = sel.value;
  sel.replaceChildren(el('option', { value: '', texto: 'Todos' }), ...tipos.map((t) => el('option', { value: t, texto: TIPO_PT[t] ?? t })));
  sel.value = tipos.includes(escolhido) ? escolhido : '';
  const lista = r.linhas.filter((l) => !sel.value || l.tipos.includes(sel.value))
    .sort((a, b) => (ordem === 'ouro' ? (b.melhorOuro?.ouroH ?? 0) - (a.melhorOuro?.ouroH ?? 0) : (b.melhorXp?.xpH ?? 0) - (a.melhorXp?.xpH ?? 0)));
  const melhor = lista[0];
  const ativo = r.linhas.find((l) => l.ativo);
  const ganho = ativo && melhor && melhor !== ativo && ordem === 'xp' && ativo.melhorXp?.xpH ? melhor.melhorXp.xpH / ativo.melhorXp.xpH - 1 : null;
  $('farm-estado').replaceChildren(...comPontos([
    `${inteiro(r.linhas.length)} de ${inteiro(r.total)} pokémon calculados`,
    ganho > 0.005 ? `o melhor rende ${Math.round(ganho * 100)}% a mais que o de agora` : ativo ? 'o de agora já é o melhor desta lista' : null,
  ]));
  $('farm-lista').replaceChildren(...(lista.length ? lista.map((l) => el('li', { class: `farm-linha${l.ativo ? ' atual' : ''}` },
    el('span', { class: 'farm-topo' }, icPk(l.nome, 32), el('b', {}, fixo(l.nome)), l.shiny ? ' ✦' : '', ' ', `nível ${inteiro(l.nivel)}`, ...(l.ativo ? [' · ', 'caçando agora'] : l.equipe ? [' · ', 'na equipe'] : []), ...(l.inicial ? [' · ', 'inicial'] : [])),
    el('small', {}, ...comPontos(l.tipos.map((t) => TIPO_PT[t] ?? t))),
    el('span', {}, 'XP:', ' ', ...(l.melhorXp ? [fixo(l.melhorXp.nome), ' · ', `${curto(l.melhorXp.xpH)}/h`, ' · ', `${inteiro(l.melhorXp.abatesH)} abates/h`] : ['—'])),
    el('span', {}, 'Ouro:', ' ', ...(l.melhorOuro ? [fixo(l.melhorOuro.nome), ' · ', `${curto(l.melhorOuro.ouroH)}/h`] : ['—']))))
    : [el('li', { class: 'discreto', texto: 'Nenhum pokémon desse elemento.' })]));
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

// ---------- 1.2: Objetivos, Histórico, Meta de ouro, diamantes do Discord, Finanças e avisos de fora ----------

function desenharObjetivos() {
  if (!ctl) return;
  const q = ctl.mais.quadro();
  const salvarSem = (id) => { ctl.mais.salvarObjetivos(ctl.mais.objetivos.itens.filter((i) => i.id !== id)); desenharObjetivos(); };
  $('objetivos-lista').replaceChildren(...(q.quadro.length ? q.quadro.map((o) => el('li', { class: 'objetivo' },
    el('div', { class: 'objetivo-topo' }, el('b', { translate: 'no', texto: o.texto }), botao('Tirar', () => salvarSem(o.id), { class: 'discreto-btn' })),
    el('p', { class: 'discreto' }, o.virada, ' · ', `zera em ${duracao(o.faltaMs)}`),
    el('div', { class: 'objetivo-contas' }, ...o.contas.map((c) => el('label', { class: `objetivo-conta${c.feito ? ' feito' : ''}` },
      el('input', { type: 'checkbox', checked: c.feito, onchange: (ev) => { ctl.mais.marcarObjetivo(o.id, c.nick, ev.target.checked); desenharObjetivos(); } }),
      fixo(c.nick)))))) : [el('li', { class: 'discreto', texto: 'Nenhum objetivo ainda. Inclua o seu ou toque numa sugestão.' })]));
  const tem = new Set(q.quadro.map((o) => o.texto.toLowerCase()));
  $('objetivos-sugestoes').replaceChildren(...q.sugestoes.filter((x) => !tem.has(x.texto.toLowerCase())).map((x) =>
    botao(`+ ${x.texto}`, () => incluirObjetivo(x.texto, x.zera), { class: 'pequeno' })));
}

function incluirObjetivo(texto, zera) {
  const t = String(texto ?? '').trim();
  if (!t) return;
  const id = `o${Date.now().toString(36)}`;
  ctl.mais.salvarObjetivos([...ctl.mais.objetivos.itens, { id, texto: t, zera }]);
  $('objetivo-texto').value = '';
  desenharObjetivos();
}

let histDias = 30;
function desenharHistorico() {
  if (!contaAberta) return;
  for (const b of document.querySelectorAll('#hist-dias [data-dias]')) b.setAttribute('aria-checked', String(Number(b.dataset.dias) === histDias));
  const r = ctl.mais.historicoDaConta(contaAberta, histDias);
  if (!r.ok) { $('hist-totais').replaceChildren(); $('hist-hunts').replaceChildren(); $('hist-quedas').replaceChildren(); return; }
  const t = r.totais;
  $('hist-totais').replaceChildren(...visor([
    ['XP do treinador', curto(t.xpTr)], ['Ouro', curto(t.ouro), 'ganho'], ['Capturas', inteiro(t.capturas)], ['Online', `${inteiro(Math.round(t.ms / 3_600_000))} h`], ['Dias ativos', inteiro(r.diasAtivos)],
  ]).childNodes);
  $('hist-hunts').replaceChildren(...(r.hunts.length ? r.hunts.slice(0, 8).map((h) => el('li', {},
    fixo(h.nome ?? h.slug), ' · ', `${curto(h.xpH ?? 0)} XP/h`, ' · ', `${curto(h.ouroH ?? 0)} ouro/h`, ' · ', `${inteiro(Math.round(h.ms / 3_600_000))} h`))
    : [el('li', { class: 'discreto', texto: 'O histórico começa a contar agora: volte daqui a alguns minutos.' })]));
  const nomesQueda = { caiu: 'caiu', voltou: 'voltou', 'aberta-em-outro-lugar': 'aberta em outro lugar', bloqueada: 'bloqueada', 'sessao-invalida': 'sessão expirou', excluida: 'excluída' };
  $('hist-quedas').replaceChildren(...(r.quedas.length ? r.quedas.slice(0, 15).map((q) => el('li', {},
    new Date(q.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), ' · ', nomesQueda[q.tipo] ?? q.tipo,
    q.ms != null ? ` (${duracao(q.ms)})` : '', q.motivo ? ` · ${q.motivo}` : ''))
    : [el('li', { class: 'discreto', texto: 'Nenhuma queda anotada.' })]));
}

function desenharMeta() {
  if (!contaAberta) return;
  const alvo = lerNumero($('meta-ouro').value);
  if (!alvo) { $('meta-resultado').textContent = 'Diga quanto ouro quer ter e o app mostra quando chega, pelo lucro por hora de agora.'; return; }
  const r = ctl.mais.meta(contaAberta, alvo);
  if (!r.ok) { $('meta-resultado').textContent = r.motivo; return; }
  if (r.chegou) { $('meta-resultado').textContent = 'A conta já tem esse ouro.'; return; }
  $('meta-resultado').replaceChildren(...comPontos([`Falta ${curto(r.falta)} de ouro`, r.horas == null ? 'sem lucro por hora medido agora' : `chega em ~${horasTexto(r.horas)}`]));
}

function desenharResgates() {
  if (!contaAberta) return;
  const r = ctl.mais.estadoDosResgates(contaAberta);
  $('discord-situacao').replaceChildren(...comPontos([`${inteiro(r.diamantes)} diamantes na conta`, r.diamantes30d ? `+${inteiro(r.diamantes30d)} do Discord em 30 dias` : null, r.situacao?.texto ?? null]));
  $('discord-resgatar').disabled = !r.online || r.pendente;
  $('discord-registros').replaceChildren(...r.registros.map((x) => el('li', {},
    new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }), x.codigo ? ` · ${x.codigo}` : '', ' · ', x.texto)));
}

function resgatarCodigo() {
  const r = ctl.mais.resgatarCodigo(contaAberta, $('discord-codigo').value);
  if (!r.ok) { avisar(`Não resgatou: ${r.motivo}.`, 7000); return; }
  $('discord-codigo').value = '';
  desenharResgates();
}

function desenharLucroEComparar(ex) {
  const l = ex.lucro;
  const moedas = [['ouro', 'de ouro'], ['gemas', 'gemas']].filter(([m]) => l.totais[m]).map(([m, n]) => `${l.totais[m] >= 0 ? '+' : ''}${inteiro(l.totais[m])} ${n}`);
  $('fin-lucro-total').textContent = moedas.length ? `Lucro no período: ${moedas.join(' · ')}` : '';
  $('fin-lucro').replaceChildren(...(l.pares.length ? l.pares.slice(0, 20).map((p) => el('li', {},
    el('span', { translate: 'no', texto: p.desc }), ' · ', `comprou por ${inteiro(p.custo)}`, ' · ', `vendeu por ${inteiro(p.recebido)}`,
    p.lucro != null ? el('b', { class: p.lucro >= 0 ? 'ganho' : 'texto-alerta', texto: ` ${p.lucro >= 0 ? '+' : ''}${inteiro(p.lucro)}` }) : ' (moedas diferentes)',
    botao('Desligar', () => { ctl.mercado.ligarVenda(p.vendaId, 0); desenharFinancas(); }, { class: 'discreto-btn' })))
    : [el('li', { class: 'discreto', texto: 'Nenhuma revenda ligada no período.' })]));
  $('fin-sem-ligar').replaceChildren(...l.semLigar.slice(0, 10).map((v) => el('li', {},
    el('span', { translate: 'no', texto: v.desc }), ' · ', 'de qual compra?', ' ',
    el('select', { onchange: (ev) => { if (ev.target.value) { ctl.mercado.ligarVenda(v.id, Number(ev.target.value)); desenharFinancas(); } } },
      el('option', { value: '', texto: 'Escolha…' }), ...v.opcoes.map((o) => el('option', { value: String(o.id), texto: `${new Date(o.em).toLocaleDateString('pt-BR')} · ${o.desc} · ${inteiro(Math.abs(o.valor))}` }))))));
  const c = ctl.mais.comparar(Math.max(7, Number($('fin-dias').value) || 7));
  const cab = ['Conta', 'XP/h', 'Ouro/h', 'Dias ativos', 'Quedas', 'Gasto de ouro', 'Resultado'];
  $('fin-comparar').replaceChildren(
    el('thead', {}, el('tr', {}, ...cab.map((t) => el('th', { texto: t })))),
    el('tbody', {}, ...c.contas.map((x) => el('tr', {},
      el('td', { translate: 'no', texto: x.nick }), el('td', { texto: x.xpH != null ? curto(x.xpH) : '—' }), el('td', { texto: x.ouroH != null ? curto(x.ouroH) : '—' }),
      el('td', { texto: inteiro(x.diasAtivos) }), el('td', { texto: inteiro(x.quedas) }), el('td', { texto: curto(x.gastoOuro) }),
      el('td', { class: x.resultadoOuro >= 0 ? 'ganho' : 'texto-alerta', texto: `${x.resultadoOuro >= 0 ? '+' : ''}${curto(x.resultadoOuro)}` })))));
}

// Avisos de fora: Discord (webhook) e Telegram (bot). Os segredos ficam no cofre cifrado; o app não os mostra de novo.
const buscarParaFora = (url, op = {}) => buscar(url, op);
const envioDiscord = new EnvioDiscord({ fetch: buscarParaFora, log: (t) => anotar(t) });
const envioTelegram = new EnvioTelegram({ fetch: buscarParaFora, log: (t) => anotar(t) });
let externos = { ligado: false };
let segredos = { discord: null, telegram: null };
const CHAVE_EXTERNOS = 'prefs/externos.json';

async function carregarExternos() {
  try { const c = await armazem.ler(CHAVE_EXTERNOS); if (c?.texto) externos = { ...externos, ...JSON.parse(c.texto) }; } catch { /* padrão */ }
  try { segredos.discord = await cofre.lerSegredo('discord'); } catch { segredos.discord = null; }
  try { segredos.telegram = await cofre.lerSegredo('telegram'); } catch { segredos.telegram = null; }
}

function desenharExternos() {
  $('externos-ligado').checked = !!externos.ligado;
  $('discord-salvo').replaceChildren(...(segredos.discord?.url ? ['Salvo:', ' ', el('span', { translate: 'no', texto: mascararWebhook(segredos.discord.url) })] : ['Nenhum webhook salvo.']));
  const t = segredos.telegram;
  $('telegram-salvo').replaceChildren(...(t?.token ? ['Salvo:', ' ', el('span', { translate: 'no', texto: mascararToken(t.token) }), ' · ', t.chat ? 'chat encontrado' : 'falta descobrir o chat'] : ['Nenhum bot salvo.']));
}

function mandarParaFora(aviso) {
  if (!externos.ligado) return;
  const imagem = imagemDoAviso(aviso, ctl?.caca?.jogo?.especies);
  if (segredos.discord?.url) envioDiscord.enviar(segredos.discord.url, aviso, imagem);
  if (segredos.telegram?.token && segredos.telegram?.chat) envioTelegram.enviar(segredos.telegram.token, segredos.telegram.chat, aviso, imagem);
}

async function salvarDiscord() {
  const url = $('discord-url').value.trim();
  if (!webhookValido(url)) { $('externos-estado').textContent = 'Esse não é um endereço de webhook do Discord.'; return; }
  segredos.discord = { url };
  await cofre.guardarSegredo('discord', segredos.discord);
  $('discord-url').value = '';
  $('externos-estado').textContent = 'Webhook salvo.';
  anotar('Discord: webhook salvo');
  desenharExternos();
}

async function salvarTelegram() {
  const token = $('telegram-token').value.trim();
  if (!tokenValido(token)) { $('externos-estado').textContent = 'Esse não é um token de bot do Telegram.'; return; }
  segredos.telegram = { token, chat: null };
  await cofre.guardarSegredo('telegram', segredos.telegram);
  $('telegram-token').value = '';
  $('externos-estado').textContent = 'Token salvo. Mande uma mensagem para o seu bot e toque em Descobrir o chat.';
  anotar('Telegram: token salvo');
  desenharExternos();
}

async function descobrirChat() {
  if (!segredos.telegram?.token) { $('externos-estado').textContent = 'Salve o token do bot antes.'; return; }
  const r = await envioTelegram.descobrirChat(segredos.telegram.token);
  if (!r.ok) { $('externos-estado').textContent = r.erro ?? 'Não achei o chat: mande uma mensagem para o bot e tente de novo.'; return; }
  segredos.telegram = { ...segredos.telegram, chat: r.chat.id };
  await cofre.guardarSegredo('telegram', segredos.telegram);
  $('externos-estado').textContent = 'Chat encontrado e salvo.';
  anotar('Telegram: chat encontrado e salvo');
  desenharExternos();
}

async function testarFora(qual) {
  const r = qual === 'discord'
    ? (segredos.discord?.url ? await envioDiscord.testar(segredos.discord.url) : { ok: false, erro: 'Nenhum webhook salvo.' })
    : (segredos.telegram?.token && segredos.telegram?.chat ? await envioTelegram.testar(segredos.telegram.token, segredos.telegram.chat) : { ok: false, erro: 'Salve o token e descubra o chat antes.' });
  $('externos-estado').textContent = r.ok ? 'Mandei o aviso de teste.' : (r.erro ?? `Não foi (status ${r.status ?? '?'}).`);
}

async function apagarSegredo(qual) {
  if (!confirmar(qual === 'discord' ? 'Apagar o webhook do Discord deste aparelho?' : 'Apagar o bot do Telegram deste aparelho?')) return;
  await cofre.apagarSegredo(qual);
  segredos[qual] = null;
  $('externos-estado').textContent = 'Apagado.';
  desenharExternos();
}

// ---------- Atividade e Parar tudo ----------

// Aviso do Mercado: o botão abre a compra já preenchida (ela só sai com o seu toque em Confirmar).
function botaoDoAlvo(alvo) {
  const a = String(alvo ?? '');
  if (a.startsWith('compra:pk:')) {
    return botao('Abrir a compra', () => {
      const x = ctl.pk.anuncio(a.slice('compra:pk:'.length));
      if (!x) { avisar('O anúncio não está mais na vitrine.', 5000); return; }
      mostrarAba('mercado');
      $('bloco-vitrine').open = true;
      desenharVitrine();
      comprarDaVitrine(x);
    }, { class: 'pequeno' });
  }
  const m = /^compra:item:(\d+):(gold|orb)$/.exec(a);
  if (m) {
    return botao('Abrir a compra', () => {
      const nome = ctl.mercado.mapaDeNomes().get(Number(m[1]));
      mostrarAba('mercado');
      if (nome) prepararCompra(nome, m[2]);
    }, { class: 'pequeno' });
  }
  return null;
}

function desenharAtividade() {
  if (!ctl) return;
  const a = ctl.extras.atividade();
  $('atividade-novos').hidden = !a.novos;
  $('atividade-novos').textContent = `${a.novos} novo${a.novos === 1 ? '' : 's'}`;
  if (!$('bloco-atividade').open) return;
  const lista = atividadeDe ? a.lista.filter((x) => x.nick === atividadeDe) : a.lista;
  $('atividade-filtro').hidden = !atividadeDe;
  if (atividadeDe) $('atividade-filtro').replaceChildren('Só os avisos de', ' ', fixo(atividadeDe), ' ', botao('Ver todos', () => { atividadeDe = null; desenharAtividade(); }, { class: 'pequeno' }));
  $('atividade-lista').replaceChildren(...(lista.length ? lista.map((x) => el('li', {},
    el('span', { class: 'hora', texto: new Date(x.em).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) }),
    el('b', { texto: x.titulo }), x.texto ? el('span', { texto: x.texto }) : null, botaoDoAlvo(x.alvo)))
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

// O selvagem que mais aparece na hunt (o motor devolve o nome em `especie`): para o ícone da linha.
const principalDaHunt = (l) => (l.especie && l.especie !== l.nome ? l.especie : null);
// O risco da hunt, como no hub: morre de um golpe, golpe forte ou seguro.
function riscoDaHunt(l) {
  if (l.inviavel) return el('span', { class: 'risco-alto', texto: 'não mata' });
  if (l.umHit) return el('span', { class: 'risco-alto', title: 'Um golpe dele pode tirar todo o seu HP' }, `morre ~${inteiro(l.mortesH)}/h`);
  if (l.riscoPct >= 0.5) return el('span', { class: 'risco-medio', title: 'O pior golpe dele tira essa parte do seu HP' }, `golpe de ${Math.round(l.riscoPct * 100)}% do HP`);
  return el('span', { class: 'risco-ok', texto: 'seguro' });
}
// Drops raros por hora ("1 a cada").
function aCada(porH) {
  if (!porH || !(porH > 0)) return '—';
  const h = 1 / porH;
  if (h < 1) return `${porH.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por hora`;
  if (h < 48) return `1 a cada ${h.toLocaleString('pt-BR', { maximumFractionDigits: h < 10 ? 1 : 0 })} h`;
  return `1 a cada ${inteiro(h / 24)} dias`;
}
function desenharOutland(r) {
  const o = r.outland;
  const box = $('cacar-outland');
  box.hidden = !o?.escolhido;
  if (!o?.escolhido) return;
  const x = (m) => `×${Number(m).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}`;
  const melhor = r.linhas[0];
  box.replaceChildren(...visor([
    ['Sua Outland', `${o.escolhido.rotulo} ${x(o.escolhido.mult)}`, o.podeSubir ? 'ganho' : null],
    ['Loot Boost', o.loot ? x(o.loot.mult) : 'desligado'],
    ['Na melhor: Boss Token', melhor ? aCada(melhor.raros?.bossH) : '—', 'ganho'],
  ]).childNodes);
  if (o.podeSubir) $('cacar-estado').append(' · ', `o nível ${inteiro(o.nivel)} já libera a ${o.maximo.rotulo} ${x(o.maximo.mult)}: troque no seletor da Outland, no Mapa`);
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
  const campo = ordemCacar === 'ouro' ? 'ouroH' : ordemCacar === 'shiny' ? 'shinyH' : ordemCacar === 'outland' ? 'outland' : 'xpH';
  desenharOutland(r);
  const linhas = [...r.linhas];
  if (r.atual && !linhas.some((l) => l.slug === r.atual.slug)) linhas.push(r.atual);
  if (!linhas.length && campo === 'outland') $('cacar-estado').textContent = r.outland?.semHunts ? 'O jogo não mandou nenhuma hunt da Outland nesta conexão.' : 'O pokémon não consegue matar em nenhuma hunt da Outland liberada.';
  $('cacar-lista').replaceChildren(...linhas.map((l, i) => {
    const atual = r.atual?.slug === l.slug;
    const alvo = principalDaHunt(l);
    return el('li', { class: atual ? 'atual' : null },
      el('span', { class: 'hunt-nome' }, alvo ? icPk(alvo, 26, 'ic-hunt') : null, fixo(`${atual && i >= r.linhas.length ? '' : `${i + 1}. `}${l.nome}`)),
      el('span', { class: 'hunt-num' },
        ...(campo === 'outland'
          ? ['Boss Token ', el('strong', { texto: aCada(l.raros?.bossH) }), ' · ', 'raro ', el('strong', { texto: aCada(l.raros?.raroH) }), ' · ', `${curto(l.abatesH)} abates/h`]
          : ['XP/h ', el('strong', { texto: curto(l.xpH) }), ' · Ouro/h ', el('strong', { texto: curto(l.ouroH) }),
            campo === 'shinyH' ? [' · Shiny/h ', el('strong', { texto: (Number(l.shinyH) || 0).toLocaleString('pt-BR', { maximumFractionDigits: 3 }) })] : null]),
        ` · nv ${inteiro(l.nivel)}`, ' · ', riscoDaHunt(l)),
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
  $('topo-adicionar').addEventListener('click', () => $('adicionar').click());
  $('status-registro').addEventListener('click', () => { mostrarAba('ajustes'); $('bloco-registro').open = true; desenharRegistro(); $('bloco-registro').scrollIntoView({ block: 'start' }); });
  const relogioDaBarra = () => { $('status-hora').textContent = `${hora()} · PokeHubIdle ${VERSAO}`; };
  relogioDaBarra();
  setInterval(relogioDaBarra, 1000);
  arrumarLargura();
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
  $('meta-ouro').addEventListener('input', desenharMeta);
  $('bloco-bolsa').addEventListener('toggle', desenharBolsa);
  $('bloco-pontos').addEventListener('toggle', desenharPontos);
  $('pontos-plataforma').addEventListener('change', desenharPontos);
  $('pontos-dias').addEventListener('click', (ev) => { const b = ev.target.closest('[data-dias]'); if (!b) return; pontosDias = Number(b.dataset.dias); desenharPontos(); });
  if (noPc()) {
    $('bloco-pc').hidden = false;
    setInterval(desenharMonitor, 5_000);
    $('bloco-pc').addEventListener('toggle', desenharMonitor);
    $('flutuante-ligado').addEventListener('change', (ev) => ligarFlutuante(ev.target.checked));
    $('atalhos-ver').addEventListener('click', verAtalhos);
    try { pc.aoFecharFlutuante(() => { flutuanteLigado = false; $('flutuante-ligado').checked = false; }); } catch { /* sem eventos */ }
  } else setInterval(desenharMemoriaDasLives, 15_000);
  $('farm-calcular').addEventListener('click', calcularFarm);
  $('farm-ordem').addEventListener('change', desenharFarm);
  $('farm-tipo').addEventListener('change', desenharFarm);
  $('apoie-chave').textContent = APOIO.chave;
  $('apoie-copiar-codigo').addEventListener('click', () => copiar(codigoPix(), 'Código Pix copiado. Cole no app do seu banco.'));
  $('apoie-copiar-chave').addEventListener('click', () => copiar(APOIO.chave, 'Chave Pix copiada.'));
  $('apoie-copiar-ref').addEventListener('click', () => copiar(LINK_INDICACAO, 'Link de indicação copiado.'));
  $('apoie-abrir-ref').addEventListener('click', async () => { try { await android.abrirPagina(LINK_INDICACAO); } catch (erro) { $('apoie-estado').textContent = `Não abriu: ${erro.message}`; } });
  $('topo-apoie').addEventListener('click', () => { mostrarAba('ajustes'); $('bloco-apoie').open = true; $('bloco-apoie').scrollIntoView({ block: 'start' }); });
  for (const id of ['plano-treinador', 'plano-pokemon', 'plano-boost']) $(id).addEventListener('input', () => { clearTimeout(planoTimer); planoTimer = setTimeout(calcularPlano, 300); });
  $('hist-dias').addEventListener('click', (ev) => { const b = ev.target.closest('[data-dias]'); if (b) { histDias = Number(b.dataset.dias); desenharHistorico(); } });
  $('discord-resgatar').addEventListener('click', resgatarCodigo);
  $('objetivo-incluir').addEventListener('click', () => incluirObjetivo($('objetivo-texto').value, $('objetivo-zera').value));
  $('externos-ligado').addEventListener('change', async (ev) => { externos.ligado = ev.target.checked; await armazem.gravar(CHAVE_EXTERNOS, JSON.stringify(externos)).catch(() => {}); anotar(`Avisos de fora ${externos.ligado ? 'ligados' : 'desligados'}`); });
  $('discord-salvar').addEventListener('click', salvarDiscord);
  $('discord-testar').addEventListener('click', () => testarFora('discord'));
  $('discord-apagar').addEventListener('click', () => apagarSegredo('discord'));
  $('telegram-salvar').addEventListener('click', salvarTelegram);
  $('telegram-descobrir').addEventListener('click', descobrirChat);
  $('telegram-testar').addEventListener('click', () => testarFora('telegram'));
  $('telegram-apagar').addEventListener('click', () => apagarSegredo('telegram'));
  $('bloco-externos').addEventListener('toggle', () => { if ($('bloco-externos').open) desenharExternos(); });
  $('auto-bola').addEventListener('change', (ev) => mudarAutomacao({ autoBallSemParar: ev.target.value === 'semParar', autoBallAteCapturar: ev.target.value === 'ateCapturar' }));
  $('auto-pocao').addEventListener('change', (ev) => mudarAutomacao({ autoPotion: ev.target.checked }));
  $('auto-revive').addEventListener('change', (ev) => mudarAutomacao({ autoRevive: ev.target.checked }));
  $('dialogo-conta').addEventListener('close', () => { contaAberta = null; clearInterval(timerDetalhes); });
  $('passe-auto').addEventListener('change', async (ev) => { await ctl.mudarPrefs({ passe: ev.target.checked }); anotar(`Resgate do Passe ${ev.target.checked ? 'ligado' : 'desligado'}`); });
  $('venda-npc-ligado').addEventListener('change', async (ev) => {
    if (ev.target.checked && !confirmar('Ligar a venda ao NPC? Em todas as contas, os pokémon parados no Depot com nota abaixo do limite são vendidos um por vez. Venda ao NPC não se desfaz.')) { ev.target.checked = false; return; }
    await ctl.mudarPrefs({ vendaNpc: { ligado: ev.target.checked } });
    anotar(`Venda ao NPC ${ev.target.checked ? 'ligada' : 'desligada'}`);
  });
  $('venda-npc-nota').addEventListener('change', async (ev) => { const n = Number(String(ev.target.value).replace(',', '.')); if (Number.isFinite(n)) await ctl.mudarPrefs({ vendaNpc: { notaLimite: n } }); desenharJogo(); });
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
  $('vit-ler').addEventListener('click', lerVitrineAgora);
  $('vit-busca').addEventListener('input', () => { clearTimeout(planoTimer); planoTimer = setTimeout(desenharVitrine, 250); });
  $('vit-aviso-salvar').addEventListener('click', salvarAlertaVitrine);
  $('vit-aviso-bloco').addEventListener('toggle', desenharAlertaVitrine);
  $('vit-ordem').addEventListener('change', (ev) => { ctl.pk.mudarOrdem(ev.target.value); desenharVitrine(); });
  for (const id of ['bloco-vitrine', 'bloco-meus-pk', 'bloco-tendencias']) $(id).addEventListener('toggle', desenharPokemonDoMercado);
  $('mpk-avaliar').addEventListener('click', desenharMeusPk);
  $('mpk-conta').addEventListener('change', desenharMeusPk);
  $('tend-moeda').addEventListener('change', desenharTendencias);
  $('tend-atualizar').addEventListener('click', desenharTendencias);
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
  ctl = new Controle({ armazem, buscar, config, plataformaLives: livesNativas, principal: () => principal(), enxuto });
  ctl.on('log', anotar);
  ctl.on('status', (e) => {
    desenharContas();
    atualizarServico();
    if (['erro', 'reconectando', 'bloqueada'].includes(e?.status)) conferirVpn();
  });
  ctl.on('mudou', () => desenharContas());
  ctl.on('atividade', () => desenharAtividade());
  // A telinha redesenha no máximo a cada 1,5 s por conta (no celular, 3 s) e nada com a tela escondida.
  const telinhaEm = new Map();
  ctl.on('telinha', ({ nick, brilhou }) => {
    if (abaAtual !== 'contas' || document.hidden) return;
    if (telinhaEm.has(nick) && !brilhou) return;
    telinhaEm.set(nick, setTimeout(() => { telinhaEm.delete(nick); if (abaAtual === 'contas' && !document.hidden) atualizarTelinha(nick); }, brilhou ? 0 : enxuto ? 3000 : 1500));
  });
  ctl.on('icones', () => desenharContas());
  ctl.on('resgate', ({ nick }) => { if (nick === contaAberta) desenharResgates(); });
  ctl.on('aviso', (a) => mandarParaFora(a));
  ctl.on('parado', () => { desenharParado(); desenharContas(); });
  desenharParado();
  desenharAtividade();
  ctl.on('galeria', () => { if (abaAtual === 'jogo') desenharGaleria(); });
  ctl.on('mercado', () => { if (abaAtual === 'mercado') desenharMercado(); });
  ctl.on('vitrine', () => { if (abaAtual === 'mercado') desenharVitrine(); });
  ctl.on('precosPk', () => { if (abaAtual === 'mercado') { desenharVitrine(); desenharTendencias(); } });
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
  await carregarExternos();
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
    if (abaAtual === 'lives') desenharLives();
    if (abaAtual === 'ajustes') desenharAjustes();
    // Voltando para a tela: conta logo o que o lado nativo leu com o app minimizado.
    ctl.lives.rodada().then(() => ctl.lives.salvarPontos()).then(() => { if (abaAtual === 'lives' || largo.matches) desenharLives(); }).catch(() => {});
  });
  if (ultimaVpn?.vpn) mostrarAba('ajustes');
}

iniciar().catch((erro) => avisar(`Erro ao abrir: ${erro.message}`));
