/* global document, confirm, FileReader */
// As telas do app de celular: Contas (cartões, telinha, trocar hunt, ver o jogo, automações), Onde caçar,
// Lives e Ajustes (reabastecer, avisos, tela apagada, backup). O trabalho fica em nucleo/app/controle.js.
// O app é só para o celular; mercado, galeria, Passe e o resto ficam no hub do PC (PokeHubIdle).

import { VERSAO } from './versao.js';
import { montarConfig } from './nucleo/config-padrao.js';
import { Controle, ROTULOS_AVISO, TIPOS_DO_APP } from './nucleo/app/controle.js';
import { Medidor } from './nucleo/app/medidor.js';
import { NOVIDADES_APP, PAGINA_VERSOES, ULTIMA_VERSAO, haVersaoNova, lerUltimaVersao, novidadesDoApp } from './nucleo/app/versoes.js';
import { montarRelatorio } from './nucleo/relatorio-erro.js';
import { APOIO, codigoPix } from './nucleo/pix.js';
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
  if (nome === 'lives') desenharLives();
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
  // Campos do cartão escolhidos em Ajustes > Cartão da conta (todos ligados até você desligar algum).
  const campo = { emCampo: true, nivel: true, sessao: true, custos: true, depot: true, ...(ctl.prefs.cartao?.campos ?? {}) };
  const t = c.teto;
  const depot = campo.depot && t ? el('p', { class: `depot${t.nivelDepot ? ` ${t.nivelDepot}` : ''}` }, 'Depot', ' ', el('b', { texto: inteiro(t.depot) }), ` / ${inteiro(t.maxDepot)}`, ' · ', t.nivelColecao === 'cheio' ? el('b', { texto: 'Coleção cheia' }) : `Coleção ${inteiro(t.colecao)}`) : null;
  const equipe = campo.emCampo && c.equipe?.length ? el('div', { class: 'equipe', 'aria-label': 'Pokémon em campo' }, ...c.equipe.map((pk) => el('span', { class: `equipe-pk${pk.desmaiado ? ' desmaiado' : ''}${pk.ativo ? ' ativo' : ''}`, title: `${pk.nome ?? ''}${pk.nivel != null ? ` nv ${pk.nivel}` : ''}${pk.desmaiado ? ' (desmaiado)' : ''}` }, icPk(pk.nome, 28), pk.desmaiado ? el('i', { 'aria-hidden': 'true', texto: '✕' }) : null))) : null;
  const custos = campo.custos && c.custos?.custoH != null ? el('p', { class: 'discreto custos-linha' }, `custo ${curto(c.custos.custoH)}/h`, ' · ', `lucro ${curto(c.custos.lucroH ?? 0)}/h`) : null;
  // Verificação de humano: as ações da conta param até você confirmar no jogo (o app nunca responde por você).
  const captcha = c.captcha ? el('div', { class: 'captcha', role: 'alert' }, el('p', {}, el('b', { texto: 'O jogo pediu verificação de humano.' }), ' ', 'Abra o jogo e confirme que é você; até lá o app não manda nada por esta conta.'), botao('Ver o jogo', () => verJogo(c.nick), { class: 'ambar', disabled: !!noJogo })) : null;
  return el('li', { 'data-nick': c.nick, class: `cartao${c.captcha ? ' com-captcha' : ''}` },
    el('div', { class: 'conta-painel' },
    el('div', { class: 'conta-topo' },
      el('i', { class: `ponto ${classeDoStatus(c.status)}`, 'aria-hidden': 'true' }),
      el('h3', { class: 'conta-nick', translate: 'no', texto: c.nick }),
      vipTexto ? el('span', { class: 'selo', texto: vipTexto }) : null,
      c.nick === principal() ? el('span', { class: 'selo discreto-selo', texto: 'principal' }) : null,
      c.avisosNovos ? el('button', { type: 'button', class: 'conta-avisos', title: 'Ver os avisos desta conta', onclick: () => verAvisosDaConta(c.nick) }, `${c.avisosNovos} aviso${c.avisosNovos === 1 ? '' : 's'}`) : null,
      el('span', { class: `conta-status ${classeDoStatus(c.status)}` }, status)),
    captcha,
    el('div', { class: 'mini-cards' },
      campo.nivel ? miniCard('Treinador', nivelLinha(c.nivel), barrinha(c.nivelPct)) : null,
      campo.emCampo || campo.nivel ? miniCard(c.ativo?.nome ?? 'Pokémon', campo.nivel ? nivelLinha(c.ativo?.nivel) : null, campo.nivel ? barrinha(c.ativo?.pct) : null) : null,
      el('div', { class: 'mini-card moedas' },
        el('span', { class: 'moeda ouro' }, el('b', { texto: curto(c.ouro) }), r?.ouroH ? el('small', { class: 'ganho', texto: `+${curto(r.ouroH)}` }) : null),
        el('span', { class: 'moeda' }, el('small', { texto: 'gemas ' }), el('b', { texto: inteiro(c.gemas ?? 0) })),
        el('span', { class: 'moeda' }, el('small', { texto: 'diamantes ' }), el('b', { texto: inteiro(c.diamantes ?? 0) })))),
    equipe,
    depot,
    custos,
    telinhaDaConta(c),
    el('div', { class: 'botoes conta-botoes' },
      botao('Ver o jogo', () => verJogo(c.nick), { disabled: !!noJogo || SEM_RETOMAR.includes(c.status) }),
      ligada ? botao('Pausar', () => pausar(c.nick)) : botao('Conectar', () => retomar(c.nick), { disabled: SEM_RETOMAR.includes(c.status) || noJogo === c.nick }),
      botao('Onde caçar?', () => ondeCacarDaConta(c.nick), { class: 'ambar', disabled: c.status !== 'online' }),
      botao('Automações', () => abrirDetalhes(c.nick, 'automacoes'), { class: 'largo' }))),
    campo.sessao && (e?.temEstoque || c.msOnline) ? el('div', { class: 'stats' },
      e?.temEstoque ? el('div', { class: `stat ${pouco(e.pocoes) ?? ''}`.trim() }, el('span', { class: 'mini-rotulo' }, e.pocaoNome ? fixo(e.pocaoNome) : 'Poções'), el('b', { texto: inteiro(e.pocoes?.qtd) }), el('small', { texto: duraTexto(e.pocoes) ?? '' })) : null,
      e?.temEstoque ? el('div', { class: `stat ${pouco(e.bolas) ?? ''}`.trim() }, el('span', { class: 'mini-rotulo' }, e.bolaNome ? fixo(e.bolaNome) : 'Bolas'), el('b', { texto: inteiro(e.bolas?.qtd) }), el('small', { texto: duraTexto(e.bolas) ?? '' })) : null,
      c.capturas?.total ? el('div', { class: 'stat' }, el('span', { class: 'mini-rotulo', texto: 'Capturas' }), el('b', { texto: inteiro(c.capturas.total) }), el('small', {}, ...comPontos([c.capturas.porH != null ? `${curto(c.capturas.porH)}/h` : null, c.capturas.shinies ? `${c.capturas.shinies} shiny` : null]))) : null,
      el('div', { class: 'stat' }, el('span', { class: 'mini-rotulo', texto: 'Online' }), el('b', { texto: c.status === 'online' ? duracao(c.msOnline) : '—' }), el('small', { texto: c.quedas ? `${c.quedas} queda${c.quedas === 1 ? '' : 's'}` : 'nesta abertura' }))) : null,
    campo.sessao && r ? el('div', { class: 'numeros-h' },
      ...[['XP do treinador', r.xpTreinadorH], ['XP do pokémon', r.xpPokemonH], ['Ouro', r.ouroH], ['Abates', r.abatesH]].map(([rot, v]) =>
        el('div', {}, el('span', { class: 'mini-rotulo', texto: rot }), el('b', { texto: v != null ? inteiro(Math.round(v)) : '—' }), el('small', { texto: 'por hora' })))) : null,
    chips.length ? el('p', { class: 'chips' }, ...chips) : null,
    el('div', { class: 'botoes fim' }, botao('Trocar hunt', () => abrirTrocaDeHunt(c.nick), { class: 'discreto-btn', disabled: c.status !== 'online' }), botao('Remover', () => remover(c.nick), { class: 'discreto-btn' })),
  );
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
  $('todas-leves').hidden = !cartoes.some((c) => ['pausada', 'parada'].includes(c.status) && noJogo !== c.nick);
  desenharOnlineTopo();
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
  let texto = ligadas.length || noJogo ? tr(`${online} de ${contas.length} conta${contas.length === 1 ? '' : 's'} online`) : null;
  // 2.1: as lives na notificação fixa: "Lives 3/4 contando" e uma linha por live (parada há 15 min ou mais).
  const lv = ctl.lives.resumo();
  if (texto && lv.ligado && lv.abertas) {
    texto += ` · ${tr('Lives')} ${lv.contando}/${lv.abertas} ${tr('contando')}`;
    for (const l of lv.lugares.filter((x) => x.tocando)) {
      texto += `\n${l.plataforma === 'twitch' ? 'Twitch' : 'Kick'} ${l.tocando}${l.dono ? ` (${l.dono})` : ''}: ${l.parada ? tr(`parada há ${l.paradaMin} min`) : l.porH != null ? `${inteiro(l.porH)} ${tr('pontos/h')}` : tr('contando')}`;
    }
  }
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

// Adicionar conta (2.1): antes do login, confirma o Grupo de Vínculo e o total de 4 contas (celular e PC somados).
function pedirAdicionar() {
  const d = $('dialogo-vinculo');
  $('vinculo-sim').checked = false;
  $('vinculo-ok').disabled = true;
  $('vinculo-total').textContent = tr(`Somando o celular e o PC. No app agora: ${ctl?.hub.sessoes.size ?? 0} de 4.`);
  d.returnValue = '';
  d.showModal();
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

// ---------- relógios ----------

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
  desenharLivesDasContas(r);
  $('lives-contando').hidden = !r.ligado || !r.abertas;
  $('lives-contando').replaceChildren(el('b', { texto: `Lives ${r.contando}/${r.abertas} contando` }), r.contando < r.abertas ? el('span', { class: 'discreto' }, ' · ', 'parada há 15 min ou mais não conta') : '');
  const nomes = { twitch: 'Twitch', kick: 'Kick' };
  const contasLigadas = r.perfis ? r.contas.filter((x) => x.ligada) : [];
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
    const estrela = l.tocando ? botao(l.sub ? '★ sou sub' : '☆ sou sub?', async () => { await ctl.lives.marcarSub(l.plataforma, l.tocando, !l.sub, l.dono ?? ''); desenharLives(); }, { class: `pequeno sub${l.sub ? ' ligado' : ''}`, title: 'Canais em que você é inscrito vêm primeiro no Automático' }) : null;
    // Conta da live (2.1): a principal ou outra com lives ligadas (cada uma com o próprio login).
    const contaSel = contasLigadas.length ? el('select', { onchange: async (ev) => { await ctl.lives.mudar({ lugar: l.indice, dono: ev.target.value }); desenharLives(); } },
      el('option', { value: '', texto: `${principal() ?? 'principal'} (principal)` }), ...contasLigadas.map((x) => el('option', { value: x.nick, texto: x.nick }))) : null;
    if (contaSel) contaSel.value = l.dono ?? '';
    return el('li', { class: l.parada ? 'parada' : null },
      el('div', { class: 'regra-topo' }, el('strong', { translate: 'no', texto: `${nomes[l.plataforma]} ${n}` }), el('span', { class: 'discreto' }, ...(l.tocando ? ['tocando', ' ', fixo(l.tocando)] : [])), estrela),
      el('div', { class: 'regra-campos' }, contaSel ? el('label', {}, 'Conta', contaSel) : null, el('label', {}, 'Live', sel), el('label', {}, 'Qualidade', qual)),
      l.parada ? el('p', { class: 'alerta-linha' }, `Parada há ${l.paradaMin} min: sem ponto novo.`, ' ', `Confira se entrou na ${nomes[l.plataforma]}${l.dono ? ` da conta ${l.dono}` : ''}.`) : null,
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
  desenharAusencia();
}

// Largura de barra pelo CSSOM (a política de conteúdo do app não deixa estilo escrito no HTML).
const largura = (e, f) => { e.style.width = `${(Math.max(0, Math.min(1, f)) * 100).toFixed(1)}%`; return e; };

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
      ctl?.avisar({ tipo: 'conta', titulo: `Versão nova do PokeHubIdle: ${versoes.ultima.versao}`, texto: 'Baixe o APK em Ajustes > Versão e novidades > Baixar o APK.' }, { forcar: true });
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
  $('versao-pagina').classList.toggle('principal', nova && !u?.apk);
  // 2.1: a última publicada sempre à vista e o APK dela para baixar direto.
  if (u) $('versao-estado').append(el('p', { class: 'discreto' }, 'Última publicada:', ' ', el('b', { translate: 'no', texto: u.versao }), u.publicadaEm ? [' · ', new Date(u.publicadaEm).toLocaleDateString('pt-BR')] : ''));
  $('versao-baixar').hidden = !(nova && u?.apk);
  if (u?.apk) $('versao-baixar').textContent = `${tr('Baixar o APK')} ${u.versao}${u.apkMB ? ` (${u.apkMB} MB)` : ''}`;
  const sv = document.querySelector('[data-resumo="versao"]');
  if (sv) sv.textContent = nova ? `${VERSAO} → ${u.versao}` : VERSAO;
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
    modo: 'Android',
    sistema: `${b.fabricante ?? '?'} ${b.modelo ?? '?'} · Android ${b.android ?? '?'}`,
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
  const lista = atividadeDe ? a.lista.filter((x) => x.nick === atividadeDe) : a.lista;
  $('atividade-filtro').hidden = !atividadeDe;
  if (atividadeDe) $('atividade-filtro').replaceChildren('Só os avisos de', ' ', fixo(atividadeDe), ' ', botao('Ver todos', () => { atividadeDe = null; desenharAtividade(); }, { class: 'pequeno' }));
  $('atividade-lista').replaceChildren(...(lista.length ? lista.map((x) => el('li', {},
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
      el('label', { class: 'linha alternar' }, el('input', { type: 'checkbox', checked: r.ligado, onchange: (ev) => { reabRegras[i].ligado = ev.target.checked; } }),
        el('span', { class: 'regra-nome' }, fixo(r.nome), r.estoque != null && e?.online ? el('small', { class: 'regra-tem' }, `tem ${inteiro(r.estoque)}`) : null)),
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
  $('adicionar').addEventListener('click', pedirAdicionar);
  $('vinculo-sim').addEventListener('change', (ev) => { $('vinculo-ok').disabled = !ev.target.checked; });
  $('dialogo-vinculo').addEventListener('close', () => { if ($('dialogo-vinculo').returnValue === 'ok') adicionar(); });
  $('regras-li').addEventListener('change', (ev) => { $('regras-ok').disabled = !ev.target.checked; });
  $('dialogo-regras').addEventListener('cancel', (ev) => { if (!ctl?.regras().aceitas) ev.preventDefault(); });
  $('dialogo-regras').addEventListener('close', async () => { if ($('dialogo-regras').returnValue === 'ok') { await ctl.mudarPrefs({ regrasLidas: true }); resumirAjustes(); } });
  $('regras-ver').addEventListener('click', abrirRegras);
  $('todas-leves').addEventListener('click', async () => {
    await ligarServico();
    const r = ctl.todasNaConexaoLeve();
    avisar([r.retomadas.length ? `Na conexão leve: ${r.retomadas.join(', ')}` : 'Nenhuma conta precisava.', r.puladas.length ? `Ficaram de fora: ${r.puladas.map((x) => `${x.nick} (${x.motivo})`).join(', ')}` : ''].filter(Boolean).join(' '), 8000);
    desenharContas();
  });
  $('online-contas').addEventListener('click', () => $('online-topo').click());
  $('online-topo').addEventListener('click', () => {
    desenharOnlineDetalhes();
    $('dialogo-online').showModal();
    const r = ctl.detalhesOnline();
    if (!r.ok) avisar(`Sem detalhes agora: ${r.motivo}.`, 5000);
  });
  $('drops-todos').addEventListener('click', async () => { await ctl.mudarPrefs({ todosDrops: true }); desenharDrops(); resumirAjustes(); });
  $('drops-nenhum').addEventListener('click', async () => { await ctl.mudarPrefs({ todosDrops: false }); desenharDrops(); resumirAjustes(); });
  $('lives-mesmo-canal').addEventListener('change', async (ev) => { await ctl.lives.mudar({ permitirMesmoCanal: ev.target.checked }); desenharLives(); });
  $('auto-todas').addEventListener('click', () => {
    if (!contaAberta || !confirmar('Copiar estas automações para as outras contas online? Sem VIP, a bola automática vai desligada.')) return;
    const r = ctl.aplicarAutomacoesEmTodas(contaAberta);
    $('auto-estado').textContent = r.ok ? (r.resultado.map((x) => `${x.nick}: ${x.ok ? 'feito' : `não mudou (${x.motivo})`}`).join(' · ') || 'Não há outras contas.') : `Não copiou: ${r.motivo}.`;
  });
  $('versao-baixar').addEventListener('click', async () => {
    const u = versoes.ultima;
    if (!u?.apk) return;
    try { await android.abrirPagina(u.apk); avisar('O download do APK abriu no navegador. Quando terminar, toque na notificação para instalar por cima (o login continua).', 9000); } catch (erro) { avisar(`Não abriu o download: ${erro.message}`, 6000); }
  });
  for (const id of ['bloco-cartao', 'bloco-drops', 'bloco-regras']) $(id).addEventListener('toggle', () => { if (!$(id).open || !ctl) return; if (id === 'bloco-cartao') desenharCartaoCampos(); if (id === 'bloco-drops') desenharDrops(); if (id === 'bloco-regras') desenharRegrasDoJogo(); });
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
  $('bloco-pontos').addEventListener('toggle', desenharPontos);
  $('pontos-plataforma').addEventListener('change', desenharPontos);
  $('pontos-dias').addEventListener('click', (ev) => { const b = ev.target.closest('[data-dias]'); if (!b) return; pontosDias = Number(b.dataset.dias); desenharPontos(); });
  $('farm-calcular').addEventListener('click', calcularFarm);
  $('farm-ordem').addEventListener('change', desenharFarm);
  $('farm-tipo').addEventListener('change', desenharFarm);
  $('apoie-chave').textContent = APOIO.chave;
  $('apoie-copiar-codigo').addEventListener('click', () => copiar(codigoPix(), 'Código Pix copiado. Cole no app do seu banco.'));
  $('apoie-copiar-chave').addEventListener('click', () => copiar(APOIO.chave, 'Chave Pix copiada.'));
  $('apoie-copiar-ref').addEventListener('click', () => copiar(LINK_INDICACAO, 'Link de indicação copiado.'));
  $('apoie-abrir-ref').addEventListener('click', async () => { try { await android.abrirPagina(LINK_INDICACAO); } catch (erro) { $('apoie-estado').textContent = `Não abriu: ${erro.message}`; } });
  $('auto-bola').addEventListener('change', (ev) => mudarAutomacao({ autoBallSemParar: ev.target.value === 'semParar', autoBallAteCapturar: ev.target.value === 'ateCapturar' }));
  $('auto-pocao').addEventListener('change', (ev) => mudarAutomacao({ autoPotion: ev.target.checked }));
  $('auto-revive').addEventListener('change', (ev) => mudarAutomacao({ autoRevive: ev.target.checked }));
  $('dialogo-conta').addEventListener('close', () => { contaAberta = null; clearInterval(timerDetalhes); });
  $('lives-ligado').addEventListener('change', async (ev) => {
    if (ev.target.checked && !confirmar('Ligar as lives? Cada live tocando gasta dados e bateria (no 4G, prefira 1 lugar e 160p).')) { ev.target.checked = false; return; }
    await ctl.lives.mudar({ ligado: ev.target.checked });
    desenharLives();
  });
  $('lives-bau').addEventListener('change', async (ev) => { await ctl.lives.mudar({ pegarBau: ev.target.checked }); });
  $('lives-entrar-twitch').addEventListener('click', async () => { await ctl.lives.entrar('twitch'); anotar('Twitch: tela de entrar fechada'); });
  $('lives-entrar-kick').addEventListener('click', async () => { await ctl.lives.entrar('kick'); anotar('Kick: tela de entrar fechada'); });
  $('bloco-registro').addEventListener('toggle', () => { if ($('bloco-registro').open) desenharRegistro(); });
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
  // A telinha redesenha no máximo a cada 3 s por conta e nada com a tela escondida.
  const telinhaEm = new Map();
  ctl.on('telinha', ({ nick, brilhou }) => {
    if (abaAtual !== 'contas' || document.hidden) return;
    if (telinhaEm.has(nick) && !brilhou) return;
    telinhaEm.set(nick, setTimeout(() => { telinhaEm.delete(nick); if (abaAtual === 'contas' && !document.hidden) atualizarTelinha(nick); }, brilhou ? 0 : 3000));
  });
  ctl.on('icones', () => desenharContas());
  ctl.on('parado', () => { desenharParado(); desenharContas(); });
  desenharParado();
  desenharAtividade();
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
  ctl.on('online', () => { desenharOnlineTopo(); if ($('dialogo-online').open) desenharOnlineDetalhes(); });
  resumirAjustes();
  if (!ctl.regras().aceitas) abrirRegras();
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
  // A notificação fixa mostra as lives contando: confere a cada minuto, mesmo com o app minimizado.
  setInterval(() => atualizarServico().catch(() => {}), 60_000);
  // Uma amostra a cada 5 min (com a tela apagada pode atrasar; a conta usa o tempo real entre elas).
  setInterval(anotarMedicao, 5 * 60_000);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    anotarMedicao();
    desenharContas();
    if (abaAtual === 'lives') desenharLives();
    if (abaAtual === 'ajustes') { desenharAjustes(); resumirAjustes(); }
    conferirAcaoPendente();
    // Voltando para a tela: conta logo o que o lado nativo leu com o app minimizado.
    ctl.lives.rodada().then(() => ctl.lives.salvarPontos()).then(() => { if (abaAtual === 'lives') desenharLives(); }).catch(() => {});
  });
  if (ultimaVpn?.vpn) mostrarAba('ajustes');
  conferirAcaoPendente();
}

iniciar().catch((erro) => avisar(`Erro ao abrir: ${erro.message}`));

// ---------- lives nas outras contas (2.1) ----------
function desenharLivesDasContas(r) {
  const box = $('bloco-lives-contas');
  box.hidden = !r.contas.length;
  if (box.hidden) return;
  const ligadas = r.contas.filter((x) => x.ligada).length;
  $('lives-contas-resumo').textContent = `${ligadas} de ${r.contas.length}`;
  $('lives-perfis').hidden = r.perfis !== false;
  $('lives-perfis').textContent = tr('Este celular ainda não separa o login da Twitch e da Kick por conta (é preciso o Android System WebView atualizado, pela Play Store). Até lá, as lives ficam todas na principal.');
  $('lives-mesmo-canal').checked = !!r.permitirMesmoCanal;
  $('lives-contas').replaceChildren(...r.contas.map((x) => el('li', {},
    el('div', { class: 'regra-topo' }, el('strong', { translate: 'no', texto: x.nick }),
      el('label', { class: 'linha alternar lives-conta-chave' }, el('input', { type: 'checkbox', checked: x.ligada, onchange: async (ev) => {
        if (ev.target.checked && !confirmar(`Ligar as lives em ${x.nick}? Ela entra com a Twitch e a Kick dela (login separado). No celular são 4 lives no total: escolha em cada lugar de qual conta é a live. Cada live gasta dados e bateria.`)) { ev.target.checked = false; return; }
        await ctl.lives.mudar({ conta: x.nick, contaLigada: ev.target.checked });
        desenharLives();
      } }), x.ligada ? 'ligadas' : 'desligadas')),
    x.ligada ? el('div', { class: 'botoes' },
      botao('Entrar na Twitch', async () => { await ctl.lives.entrar('twitch', x.nick); anotar(`Twitch (${x.nick}): tela de entrar fechada`); }, { class: 'pequeno' }),
      botao('Entrar na Kick', async () => {
        if (!confirmar(`Essa Kick fica presa a ${x.nick} para sempre: o PokeIdle só deixa vincular uma conta da Kick uma vez. Use aqui a Kick que você vai vincular a ${x.nick} no jogo. Continuar?`)) return;
        await ctl.lives.entrar('kick', x.nick);
        anotar(`Kick (${x.nick}): tela de entrar fechada`);
      }, { class: 'pequeno' })) : null,
  )));
}

// ---------- treinadores online (2.1) ----------
function desenharOnlineTopo() {
  const o = ctl?.online;
  for (const id of ['online-topo', 'online-contas']) {
    $(id).hidden = o?.online == null;
    if (o?.online != null) $(id).textContent = `${inteiro(o.online)} online`;
  }
}
function desenharOnlineDetalhes() {
  const d = ctl.onlineUnicos;
  const quando = (t) => (t ? new Date(t).toLocaleDateString('pt-BR') : '');
  const itens = [['Online agora', inteiro(ctl.online?.online)]];
  if (d?.unicos != null) itens.push(['Pessoas diferentes', inteiro(d.unicos)]);
  if (d?.paises != null) itens.push(['Países', inteiro(d.paises)]);
  if (d?.recorde?.treinadores) itens.push([`Recorde (${quando(d.recorde.treinadores.em)})`, inteiro(d.recorde.treinadores.n)]);
  if (d?.recorde?.unicos) itens.push([`Recorde de pessoas (${quando(d.recorde.unicos.em)})`, inteiro(d.recorde.unicos.n)]);
  $('online-numeros').replaceChildren(...visor(itens, 'mini').childNodes);
}

// ---------- Ajustes 2.1: resumo de cada seção, cartão, drops e regras ----------
const NOMES_TEMA = { auto: 'Automático', pokeidle: 'PokeIdle', 'pokeidle-escuro': 'PokeIdle escuro', atual: 'Clássico', campeonato: 'Campeonato', mistica: 'Mística', pokebola: 'Pokébola' };
function resumirAjustes() {
  if (!ctl) return;
  const p = ctl.prefs;
  const contar = (o) => Object.values(o ?? {}).filter(Boolean).length;
  const drops = ctl.drops();
  const reabContas = Array.isArray(ctl.reab.config.contas) ? ctl.reab.config.contas.length : 0;
  const resumos = {
    aparencia: `${NOMES_TEMA[globalThis.TEMA?.atual] ?? 'PokeIdle'} · ${({ pt: 'Português', en: 'English', es: 'Español' })[globalThis.I18N?.idioma ?? 'pt']}`,
    cartao: `${contar(p.cartao?.campos)} de 5`,
    drops: `${drops.filter((d) => d.avisa).length} de ${drops.length} avisam`,
    reab: ctl.reab.config.ativo && reabContas ? `ligado em ${reabContas}` : 'desligado',
    avisos: p.avisos.ligado ? `${TIPOS_DO_APP.filter((t) => p.avisos.tipos[t] !== false).length} de ${TIPOS_DO_APP.length}` : 'desligados',
    versao: VERSAO,
    regras: ctl.regras().aceitas ? 'confirmadas' : 'falta confirmar',
    medicao: medidor?.ativa?.() ? 'medindo' : '',
    tela: '',
  };
  for (const x of document.querySelectorAll('[data-resumo]')) x.textContent = resumos[x.dataset.resumo] ?? '';
}
function desenharCartaoCampos() {
  const campos = ctl.prefs.cartao?.campos ?? {};
  const nomes = [['emCampo', 'Pokémon em campo (com quem desmaiou)'], ['nivel', 'Nível do treinador e do pokémon'], ['sessao', 'Sessão (tempo online e ritmo por hora)'], ['custos', 'Custos e lucro por hora'], ['depot', 'Depot e Coleção']];
  $('cartao-campos').replaceChildren(...nomes.map(([k, nome]) => el('li', {}, el('label', { class: 'linha alternar' },
    el('input', { type: 'checkbox', checked: campos[k] !== false, onchange: async (ev) => { await ctl.mudarPrefs({ campo: k, campoLigado: ev.target.checked }); resumirAjustes(); desenharContas(); } }), nome))));
}
function desenharDrops() {
  const lista = ctl.drops();
  const grupos = [['hunt', 'Nas hunts'], ['boss', 'Boss e Torre']];
  $('drops-lista').replaceChildren(...grupos.flatMap(([g, nome]) => {
    const itens = lista.filter((d) => d.grupo === g);
    return itens.length ? [el('li', { class: 'grupo-opcoes', texto: nome }), ...itens.map((d) => el('li', {}, el('label', { class: 'linha alternar' },
      el('input', { type: 'checkbox', checked: d.avisa, onchange: async (ev) => { await ctl.mudarPrefs({ drop: d.id, dropLigado: ev.target.checked }); resumirAjustes(); } }), fixo(d.nome))))] : [];
  }));
}
function desenharRegrasDoJogo() {
  const r = ctl.regras();
  const itens = () => r.lista.map((x) => el('li', {}, el('b', { texto: x.titulo }), el('span', { texto: x.texto })));
  $('regras-ajustes').replaceChildren(...itens());
  $('regras-lista').replaceChildren(...itens());
}
function abrirRegras() {
  desenharRegrasDoJogo();
  $('regras-li').checked = false;
  $('regras-ok').disabled = true;
  $('dialogo-regras').showModal();
}

// Aviso tocado com o app fechado (verificação de humano): abre o jogo daquela conta.
async function conferirAcaoPendente() {
  try {
    const a = await android.acaoPendente?.();
    if (a?.verJogo && ctl?.hub.sessoes.has(a.verJogo)) { mostrarAba('contas'); verJogo(a.verJogo); }
  } catch { /* sem a ponte */ }
}
