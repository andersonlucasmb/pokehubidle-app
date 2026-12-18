// Avisos do Windows: o que vale avisar e quando. Sem Electron, para dar para testar.
//
// Cada verificação monta uma lista de condições ({ chave, tipo, ativo, ... }). O Vigia avisa quando uma
// condição FICA ativa (e continua ativa pelo tempo de espera, para não avisar de quedas de segundos),
// uma vez só, e só arma de novo quando ela sai (ou quando `rearmar` diz que saiu de vez).

import { normalizarDropsDesligados } from './drops-raros.js';
import { REGRAS_VERSAO, normalizarCampos } from './regras.js';
import { MINUTOS_SEM_ABATE } from './painel-extras.js';
import { avisoDeVerificacao } from './avisos-eventos.js';
import { condicoesDoTeto } from './teto.js';

// O que dizer quando a conta sai do ar por regra do jogo (o limite de 4 conta PC e celular juntos na mesma rede).
export function textoDaQueda(conta) {
  if (conta.status === 'aberta-em-outro-lugar') return 'A conta foi aberta em outro lugar (navegador, outro PC ou o app do celular). Cada conta aceita uma conexão só: feche a outra antes de retomar aqui.';
  if (conta.status === 'rede-cheia') return 'A rede já tem 4 contas conectadas. O limite do jogo vale para a rede inteira: o hub do PC e o app do celular na mesma internet somam. Desconecte uma antes.';
  return conta.motivo || 'O hub está tentando reconectar.';
}

export const TIPOS_AVISO = [
  ['conta', 'Conta caiu, foi aberta em outro lugar, foi bloqueada ou está online sem abates há 10 min'],
  ['captcha', 'O jogo pediu verificação de humano (as ações da conta ficam suspensas até você confirmar no jogo)'],
  ['teto', 'Depot quase cheio (a captura para quando encher) ou Coleção cheia'],
  ['vpn', 'VPN ou proxy ligado (o jogo bloqueia): lembrete para desligar'],
  ['lives', 'Lugar de live sem live oficial livre, ou Twitch/Kick desconectada'],
  ['estoque', 'Poções ou pokébolas acabando (menos de 30 min, sem reabastecer ligado), ou revives acabando'],
  ['mercado', 'Mercado: item observado abaixo do alvo, ou oferta ÓTIMA/EXCEPCIONAL'],
  ['chocadeira', 'Ovo pronto ou chocadeira com vaga'],
  ['evento', 'Evento acabando (15 min antes)'],
  ['bonus', 'Bônus de live pronto para resgatar'],
  ['reabastecer', 'Reabastecer desligou uma regra, ou o gasto vai passar do limite do dia'],
  ['ritmo', 'Live rendendo abaixo do esperado (Twitch 320/h com baú, Kick 120/h)'],
  ['prey', 'Prey: cartela grátis do dia (às 18:00)'],
  ['passe', 'Passe de Batalha: lembrete do resgate do dia (às 20:00 e última chamada às 23:00) e resgates feitos pelo hub'],
  ['shiny', 'Shiny apareceu ou foi capturado'],
  ['drop', 'Drop raro (os fragmentos e o osso das hunts, e os drops raros de boss: peças de TM, Mega, Mystic e Safari Ticket)'],
  ['desmaio', 'Seu pokémon desmaiou (no máximo um aviso a cada 10 min)'],
  ['melhorHunt', 'Hunt melhor que a de agora (10%+ de XP/h), ou liberada quando o treinador sobe de nível'],
  ['termos', 'Termos de Uso novos para aceitar no jogo, ou guild fora do corte da Guerra de Guilds'],
  ['venda', 'Venda de um anúncio seu no mercado da comunidade'],
  ['compra', 'Resultado das compras no Mercado feitas pelo hub (feita, em parte, perdida no sorteio ou recusada)'],
  ['mensagem', 'Mensagem privada de outro jogador (amigo ou comércio)'],
  ['voto', 'Voto do IdleHub liberado de novo'],
  ['objetivos', 'Objetivo da sua lista vencendo em 1 h sem marcar'],
  ['inicial', 'Inicial liberou o Ao2 ou o TM pelos abates (Habilidades do Inicial)'],
];
// Quais avisos de venda: dos dois tipos, só em gemas ou só em ouro.
// Os que vão para o Discord quando você liga ele (dá para mudar cada um).
const DISCORD_PADRAO = new Set(['conta', 'vpn', 'lives', 'shiny', 'drop', 'venda', 'compra', 'mensagem', 'voto', 'objetivos']);
export const MOEDAS_VENDA = ['ambas', 'gemas', 'ouro'];

export const PREFS_PADRAO = Object.freeze({
  avisos: { ligado: true, mesmoNaTela: false, tipos: Object.fromEntries(TIPOS_AVISO.map(([t]) => [t, true])) },
  bandeja: { fecharParaBandeja: true, abrirComWindows: false },
  voltaHunt: { ligado: true },
  chocadeira: { ligado: true },
  vendaNpc: { ligado: false, notaLimite: 3.5 },
  tema: 'pokeidle',
});

export function normalizarPrefs(p = {}) {
  const a = p.avisos ?? {};
  const b = p.bandeja ?? {};
  return {
    // Conta principal: a que fica em destaque e recebe os bônus das lives (null = a primeira cadastrada).
    contaPrincipal: typeof p.contaPrincipal === 'string' && p.contaPrincipal ? p.contaPrincipal.slice(0, 40) : null,
    // Idioma da tela: português, inglês ou espanhol (null = o do sistema).
    idioma: ['pt', 'en', 'es'].includes(p.idioma) ? p.idioma : null,
    avisos: {
      ligado: a.ligado !== false,
      mesmoNaTela: !!a.mesmoNaTela,
      tipos: Object.fromEntries(TIPOS_AVISO.map(([t]) => [t, a.tipos?.[t] !== false])),
      vendaMoeda: MOEDAS_VENDA.includes(a.vendaMoeda) ? a.vendaMoeda : 'ambas',
      // Discord: ligado e quais tipos vão para lá (o endereço do webhook fica no cofre, não aqui).
      // Telegram: os mesmos tipos da coluna do Discord ("Celular").
      telegram: { ligado: a.telegram?.ligado === true },
      discord: {
        ligado: a.discord?.ligado === true,
        tipos: Object.fromEntries(TIPOS_AVISO.map(([t]) => [t, a.discord?.tipos?.[t] === true || (a.discord?.tipos?.[t] == null && DISCORD_PADRAO.has(t))])),
      },
    },
    // Leveza: quadros por segundo da tela do jogo (0 = sem limite) e recarga das lives de tempos em tempos (horas; 0 = desligado).
    leveza: {
      fps: [0, 15, 30, 60].includes(Number(p.leveza?.fps)) ? Number(p.leveza.fps) : 0,
      recarregarLivesH: [0, 1, 2, 4, 8, 12, 24].includes(Number(p.leveza?.recarregarLivesH)) ? Number(p.leveza.recarregarLivesH) : 0,
    },
    // Relatório flutuante: aberto ou não, modo (janela ou faixa) e onde estava.
    flutuante: {
      aberto: p.flutuante?.aberto === true,
      modo: p.flutuante?.modo === 'faixa' ? 'faixa' : 'janela',
      x: Number.isFinite(p.flutuante?.x) ? Math.round(p.flutuante.x) : null,
      y: Number.isFinite(p.flutuante?.y) ? Math.round(p.flutuante.y) : null,
      // Modo mini (janela): colunas de drop que aparecem (todas até você esconder) e se agrupa por área.
      colunas: Object.fromEntries(['shiny', 'raros', 'capturas', 'xp'].map((k) => [k, p.flutuante?.colunas?.[k] !== false])),
      porArea: p.flutuante?.porArea !== false,
    },
    // Drops raros: os que NÃO avisam (ids). Todos avisam até você desmarcar.
    dropsDesligados: normalizarDropsDesligados(p.dropsDesligados),
    // Cartão da conta: o que aparece (pokémon em campo, nível, sessão, custos, Depot).
    cartao: { campos: normalizarCampos(p.cartao?.campos) },
    // Regras do jogo confirmadas na primeira abertura (a versão dos Termos que você leu).
    regras: { aceitas: p.regras?.aceitas === REGRAS_VERSAO ? REGRAS_VERSAO : null },
    // Barra lateral com os nomes à vista (true) ou só os ícones (false; null = escolhe pelo tamanho da janela).
    lateralAberta: typeof p.lateralAberta === 'boolean' ? p.lateralAberta : null,
    // Visão geral das contas (cartões lado a lado) no lugar da telinha de uma conta só.
    visaoGeral: p.visaoGeral === true,
    // Depois de um nocaute: curar no Centro (grátis) e voltar para a mesma hunt, se o jogo não voltar sozinho.
    voltaHunt: { ligado: p.voltaHunt?.ligado !== false },
    // Ovo na bolsa e chocadeira livre: colocar para chocar.
    chocadeira: { ligado: p.chocadeira?.ligado !== false },
    // Passe de Batalha: resgatar o prêmio do dia sozinho (grátis). Desligado até a pessoa ligar.
    passe: { ligado: p.passe?.ligado === true },
    // Venda ao NPC dos pokémon parados no Depot: desligada até a pessoa ligar.
    vendaNpc: {
      ligado: p.vendaNpc?.ligado === true,
      notaLimite: Number.isFinite(Number(p.vendaNpc?.notaLimite)) ? Math.min(10, Math.max(0.5, Number(p.vendaNpc.notaLimite))) : 3.5,
    },
    // Compras pelo hub: no Mercado da Comunidade, em Gemas só com esta opção ligada (Gemas valem dinheiro).
    compras: { gemas: p.compras?.gemas === true },
    // Ícones de reserva (PokeAPI) quando o do jogo não carrega: ligado até a pessoa desligar.
    icones: { reserva: p.icones?.reserva !== false },
    tema: ['atual', 'pokeidle', 'pokeidle-escuro', 'campeonato', 'mistica', 'pokebola'].includes(p.tema) ? p.tema : 'pokeidle',
    bandeja: {
      fecharParaBandeja: b.fecharParaBandeja !== false,
      abrirComWindows: !!b.abrirComWindows,
      avisouBandeja: !!b.avisouBandeja, // o balão "o hub continua rodando" só aparece na primeira vez
    },
  };
}

// Situações da conta que não pedem aviso: online, tela do jogo aberta no hub (pausada), entrando.
const STATUS_OK = new Set(['online', 'pausada']);
const STATUS_NA_HORA = new Set(['aberta-em-outro-lugar', 'bloqueada', 'rede-cheia']);
const NOMES_BONUS = { xp: 'XP', captura: 'Captura', shiny: 'Shiny' };
const plataformaNome = (p) => (p === 'twitch' ? 'Twitch' : 'Kick');
const MIN = 60_000;
const milhoes = (v) => (v >= 1e6 ? `${(v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} mi` : Math.round(v).toLocaleString('pt-BR'));

/**
 * Condições a partir do retrato do hub.
 *  contas: [{ nick, status, motivo }]
 *  lives: [{ plataforma, escolha: { canal }, canal, resgate: [{ tipo, custo, pronto, ativoAte }] }]
 *  livesLogado: { twitch, kick } (null = ainda não sabe)
 *  extras: { nick: { estoque: { pocoes, bolas, autoPocao, autoBola, bolaPrincipal }, relogios: [...] } }
 *  mercadoAbaixo: [{ itemId, nome }] · agora
 */
export function condicoesDoHub({ contas = [], lives = [], livesLogado = {}, extras = {}, mercadoAbaixo = [], mercadoOfertas = [], agora = Date.now() }) {
  const c = [];
  for (const conta of contas) {
    const ruim = !STATUS_OK.has(conta.status) && conta.status !== 'conectando';
    c.push({
      chave: `conta:${conta.nick}`, tipo: 'conta', ativo: ruim,
      esperarMs: STATUS_NA_HORA.has(conta.status) ? 0 : 3 * MIN,
      titulo: `${conta.nick}: ${conta.status === 'aberta-em-outro-lugar' ? 'aberta em outro lugar' : conta.status === 'bloqueada' ? 'bloqueada pelo servidor' : conta.status === 'rede-cheia' ? 'limite de 4 contas na rede' : 'fora do ar'}`,
      texto: textoDaQueda(conta),
      volta: { titulo: `${conta.nick} voltou a ficar online`, texto: 'A conexão leve está de pé de novo.' },
      alvo: 'hub',
    });
    // Dados parados: online e na hunt, mas nenhum abate há 10 min (desmaiado sem revive, sem poção, hunt travada).
    c.push({
      chave: `parada:${conta.nick}`, tipo: 'conta', ativo: !ruim && (Number(conta.semAbatesMin) || 0) >= MINUTOS_SEM_ABATE, esperarMs: 0,
      titulo: `${conta.nick}: online, mas sem abates há ${MINUTOS_SEM_ABATE} min`,
      texto: 'A conta está conectada e na hunt, mas nada caiu nesse tempo. Pode ser pokémon desmaiado sem revive, falta de poção ou a hunt travada. Abra Ver o jogo para conferir.',
      volta: { titulo: `${conta.nick} voltou a caçar`, texto: 'Os abates voltaram a entrar.' },
      alvo: conta.nick,
    });
    // Verificação de humano pedida pelo jogo: as ações ficam suspensas até você confirmar no jogo.
    const v = avisoDeVerificacao(conta.nick, { celular: !!conta.celular });
    c.push({ ...v, ativo: !!conta.captcha, esperarMs: 0, volta: { titulo: `${conta.nick}: verificação confirmada`, texto: 'As ações da conta voltaram ao normal.' } });
  }
  c.push(...condicoesDoTeto(contas));
  lives.forEach((l, i) => {
    if (!l) return;
    const desligada = l.escolha?.canal === 'off';
    c.push({
      chave: `live:${i}`, tipo: 'lives', ativo: !desligada && !l.canal, esperarMs: 5 * MIN,
      titulo: `${plataformaNome(l.plataforma)}: lugar ${i + 1} sem live`,
      texto: 'Nenhuma live oficial livre para pôr nesse lugar. Os pontos desse lugar estão parados.',
      alvo: 'hub',
    });
    if (l.canal) {
      c.push({
        chave: `travada:${i}:${l.canal}`, tipo: 'lives', ativo: (l.recuperacoes ?? 0) >= 3, esperarMs: 0,
        titulo: `${plataformaNome(l.plataforma)} ${l.canal}: parou de ganhar pontos`,
        texto: 'O hub recarregou essa live 3 vezes em 2 horas e ela continua sem pontos. Abra em Assistir para ver o que a página mostra.',
        alvo: 'hub',
      });
    }
    if (l.canal) {
      const ab = l.abaixo;
      c.push({
        chave: `ritmo:${l.plataforma}:${l.canal}`, tipo: 'ritmo', ativo: !!ab, esperarMs: 30 * MIN,
        titulo: `${plataformaNome(l.plataforma)} ${l.canal}: rendendo abaixo do esperado`,
        texto: ab ? `Medido ${Math.round(l.pontosH)}/h na última hora; o esperado é ${ab.esperado}/h (${Math.round(ab.pct * 100)}%). Pode ser aviso de "ainda está assistindo?", player parado ou a live sem pontos de canal.` : '',
        alvo: 'hub',
      });
    }
    const prontos = (l.resgate ?? []).filter((r) => r.pronto && !r.ativoAte).map((r) => r.tipo).sort();
    if (l.canal) {
      c.push({
        chave: `bonus:${l.plataforma}:${l.canal}:${prontos.join(',')}`, tipo: 'bonus', ativo: prontos.length > 0, esperarMs: 0,
        titulo: `${plataformaNome(l.plataforma)} ${l.canal}: bônus pronto`,
        texto: `Dá para resgatar ${prontos.map((t) => NOMES_BONUS[t] ?? t).join(', ')}. O resgate é você quem faz, em Resgatar.`,
        alvo: 'hub',
      });
    }
  });
  // Bônus das lives só na principal: aviso na hora se uma conta secundária aparece vinculada à Twitch ou à Kick no jogo.
  for (const conta of contas) {
    for (const p of ['twitch', 'kick']) {
      c.push({
        chave: `vinculo:${conta.nick}:${p}`, tipo: 'lives', ativo: conta.principal === false && !!conta.vinculos?.[p], esperarMs: 0,
        titulo: `${conta.nick}: ${plataformaNome(p)} vinculada numa conta secundária`,
        texto: `Os bônus das lives devem ir só para a conta principal. Desvincule a ${plataformaNome(p)} dessa conta dentro do jogo.`,
        alvo: 'hub',
      });
    }
  }
  for (const p of ['twitch', 'kick']) {
    if (!lives.some((l) => l?.plataforma === p && l.canal)) continue;
    c.push({
      chave: `login:${p}`, tipo: 'lives', ativo: livesLogado[p] === false, esperarMs: 2 * MIN,
      titulo: `${plataformaNome(p)} desconectada`, texto: `Os pontos da ${plataformaNome(p)} não contam sem login. Entre de novo pelo hub.`, alvo: 'hub',
    });
  }
  for (const [nick, e] of Object.entries(extras)) {
    const est = e?.estoque;
    for (const [campo, auto, nome] of [['pocoes', 'autoPocao', 'Poções'], ['bolas', 'autoBola', est?.bolaPrincipal?.nome ?? 'Pokébolas']]) {
      const h = est?.[campo]?.horasRestantes;
      c.push({
        chave: `estoque:${nick}:${campo}`, tipo: 'estoque', ativo: h != null && h < 0.5 && !est[auto], rearmar: h == null || h >= 1 || !!est[auto], esperarMs: 0,
        titulo: `${nick}: ${nome} acabando`, texto: `Pelo gasto medido, dura uns ${Math.max(1, Math.round((h ?? 0) * 60))} min. Compre na loja ou ligue o reabastecer.`,
        alvo: 'conta:estoque',
      });
    }
    // Revive: com o revive automático ligado no jogo e sem regra no reabastecer, avisa com 5 ou menos.
    const rv = est?.revives;
    if (est?.reviveNoJogo) {
      c.push({
        chave: `estoque:${nick}:revives`, tipo: 'estoque', ativo: rv != null && rv.qtd <= 5 && !est.reabRevive, rearmar: !rv || rv.qtd > 10 || !!est.reabRevive, esperarMs: 0,
        titulo: `${nick}: revives acabando`,
        texto: rv?.qtd ? `Só ${rv.qtd} na bolsa. Sem revive, o pokémon fica desmaiado. Compre na loja ou ponha o Revive no reabastecer.` : 'Acabaram os revives. Sem revive, o pokémon fica desmaiado. Compre na loja ou ponha o Revive no reabastecer.',
        alvo: 'conta:estoque',
      });
    }
    const pr = e?.projecaoReab;
    if (pr) {
      c.push({
        chave: `reab-limite:${nick}:${pr.dia ?? ''}`, tipo: 'reabastecer', ativo: !!pr.passa, rearmar: false, esperarMs: 10 * MIN,
        titulo: `${nick}: o reabastecer não cobre o gasto do dia`,
        texto: `No gasto de agora precisa de uns ${milhoes(pr.porDia)} de ouro por dia e o limite é ${milhoes(pr.limite)}: o estoque vai baixando até acabar. Aumente o limite ou troque por um item que rende mais.`,
        alvo: 'conta:estoque',
      });
    }
    for (const r of e?.relogios ?? []) {
      if (r.grupo === 'Chocadeira' && (r.pronto || r.livre)) {
        c.push({ chave: r.pronto ? `ovo:${nick}:${r.ate ?? r.nome}` : `chocadeira-livre:${nick}`, tipo: 'chocadeira', ativo: true, esperarMs: 0,
          titulo: `${nick}: ${r.pronto ? `${r.nome} pronto` : 'chocadeira com vaga'}`, texto: r.pronto ? 'O ovo já pode ser aberto no jogo.' : 'Dá para pôr um ovo para chocar.', alvo: 'conta:relogios' });
      }
      if (r.grupo === 'Evento' && r.ate) {
        const falta = r.ate - agora;
        c.push({ chave: `evento:${nick}:${r.ate}`, tipo: 'evento', ativo: falta > 0 && falta <= 15 * MIN, esperarMs: 0,
          titulo: `${nick}: evento acabando`, texto: `${r.detalhe ? `${r.detalhe}: ` : ''}acaba em ${Math.max(1, Math.round(falta / MIN))} min.`, alvo: 'conta:relogios' });
      }
    }
  }
  for (const m of mercadoAbaixo) {
    c.push({ chave: `mercado:${m.itemId}`, tipo: 'mercado', ativo: true, esperarMs: 0,
      titulo: `Mercado: ${m.nome} abaixo do seu alvo`, texto: m.texto ?? 'Confira no jogo antes de comprar.', alvo: m.moeda ? `compra:item:${m.itemId}:${m.moeda}` : 'mercado' });
  }
  // Oferta boa sem alvo cadastrado: um aviso por preço (se aparecer um anúncio ainda menor, avisa de novo).
  for (const o of mercadoOfertas) {
    c.push({ chave: `oferta:${o.itemId}:${o.moeda}:${o.min}`, tipo: 'mercado', ativo: true, esperarMs: 0,
      titulo: `Mercado: ${o.nome} ${o.veredito} (${o.pct}% da média)`, texto: o.texto ?? 'Confira no jogo antes de comprar.', alvo: `compra:item:${o.itemId}:${o.moeda === 'orb' ? 'orb' : 'gold'}` });
  }
  return c;
}

/**
 * Pokémon da vitrine que passam do que você marcou (ganho na revenda em ouro ou gemas, ou nota na forma final).
 * Um aviso por anúncio; clicar abre a compra (que ainda pede o seu clique em Confirmar). No máximo 5 por vez.
 *  anuncios: [{ id, nome, shiny, nivel, preco, moeda, ganho, final: { nome, nota } }] · alerta: { ligado, ganhoOuro, ganhoGemas, notaFinal }
 */
export function condicoesDaVitrine(anuncios = [], alerta = {}, max = 5) {
  if (!alerta?.ligado) return [];
  const passa = (x) => (x.moeda === 'orb'
    ? alerta.ganhoGemas != null && x.ganho != null && x.ganho >= alerta.ganhoGemas
    : alerta.ganhoOuro != null && x.ganho != null && x.ganho >= alerta.ganhoOuro)
    || (alerta.notaFinal != null && Number(x.final?.nota) >= alerta.notaFinal);
  const unid = (x) => (x.moeda === 'orb' ? 'gemas' : 'de ouro');
  return anuncios.filter((x) => x?.id != null && passa(x)).slice(0, max).map((x) => ({
    chave: `vitrine:${x.id}:${x.preco}`, tipo: 'mercado', ativo: true, esperarMs: 0,
    titulo: `Mercado: ${x.shiny ? 'Shiny ' : ''}${x.nome ?? 'pokémon'}${x.nivel ? ` nível ${x.nivel}` : ''} por ${Number(x.preco).toLocaleString('pt-BR')} ${unid(x)}`,
    texto: [x.ganho != null ? `Ganho na revenda: ${x.ganho > 0 ? '+' : ''}${Number(x.ganho).toLocaleString('pt-BR')} ${unid(x)} (estimativa pela Tabela de Preços).` : null,
      x.final?.nota != null ? `Nota na forma final${x.final.nome ? ` (${x.final.nome})` : ''}: ${Number(x.final.nota).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}.` : null,
      'Clique para abrir a compra: ela só sai com o seu clique em Confirmar.'].filter(Boolean).join(' '),
    alvo: `compra:pk:${x.id}`,
  }));
}

export class Vigia {
  // `avisados`: { chave: em } de avisos já dados (vem do disco, para não repetir ao reabrir o hub).
  constructor({ avisados = {} } = {}) {
    this.estado = new Map();
    this.avisados = { ...avisados };
  }

  // Devolve os avisos a mostrar agora. Condições que sumiram da lista contam como inativas.
  verificar(condicoes, agora = Date.now()) {
    const saida = [];
    const vistas = new Set();
    for (const c of condicoes) {
      vistas.add(c.chave);
      const st = this.estado.get(c.chave) ?? { ativo: false, desde: 0, avisado: Object.hasOwn(this.avisados, c.chave) };
      if (c.ativo) {
        if (!st.ativo) { st.ativo = true; st.desde = agora; }
        if (!st.avisado && agora - st.desde >= (c.esperarMs ?? 0)) {
          st.avisado = true;
          this.avisados[c.chave] = agora;
          saida.push({ chave: c.chave, tipo: c.tipo, titulo: c.titulo, texto: c.texto, alvo: c.alvo });
        }
      } else if (c.rearmar !== false) {
        if (st.avisado && c.volta && st.ativo) saida.push({ chave: `${c.chave}:volta`, tipo: c.tipo, titulo: c.volta.titulo, texto: c.volta.texto, alvo: c.alvo });
        st.ativo = false;
        st.avisado = false;
        delete this.avisados[c.chave];
      }
      this.estado.set(c.chave, st);
    }
    // Quem saiu da lista (ovo aberto, live trocou, item deixou de ser observado) volta ao zero. Na primeira
    // rodada depois de abrir o hub, os avisados do disco ficam (o estado do jogo pode ainda não ter chegado).
    this.rodadas = (this.rodadas ?? 0) + 1;
    for (const chave of [...this.estado.keys()]) if (!vistas.has(chave)) this.estado.delete(chave);
    if (this.rodadas > 1) for (const chave of Object.keys(this.avisados)) if (!vistas.has(chave)) delete this.avisados[chave];
    return saida;
  }
}
