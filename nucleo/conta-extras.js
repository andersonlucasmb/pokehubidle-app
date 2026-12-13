import { situacaoDoInicial } from './inicial.js';
import { precoDe } from './reabastecer.js';
import { gastoNaJanela } from './metricas.js';
// O que o painel da conta mostra além do ritmo: estoque de poções e bolas, todos os bônus de XP
// e as horas online. Lê o estado do jogo (formato do servidor) e os catálogos do welcome.

const numero = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

// { id: qtd } ou [{ id|itemId|ballId, qtd|quantidade|qty|count }] -> Map id -> qtd
export function mapaDeQuantidades(v) {
  const m = new Map();
  if (Array.isArray(v)) {
    for (const x of v) {
      if (!x || typeof x !== 'object') continue;
      const id = Number(x.id ?? x.itemId ?? x.ballId);
      const q = numero(x.qtd ?? x.quantidade ?? x.qty ?? x.count ?? x.quantity);
      if (Number.isFinite(id)) m.set(id, (m.get(id) ?? 0) + q);
    }
  } else if (v && typeof v === 'object') {
    for (const [k, q] of Object.entries(v)) {
      const id = Number(k);
      const qtd = typeof q === 'object' && q ? numero(q.qtd ?? q.quantidade ?? q.qty ?? q.count) : numero(q);
      if (Number.isFinite(id)) m.set(id, qtd);
    }
  }
  return m;
}

// Nome de um item pelos catálogos do welcome (qualquer lista de objetos com id e nome).
function indexarItens(catalogos) {
  const nomes = new Map();
  const visitar = (v, prof = 0) => {
    if (!v || typeof v !== 'object' || prof > 4) return;
    if (Array.isArray(v)) { v.forEach((x) => visitar(x, prof + 1)); return; }
    const id = Number(v.id ?? v.itemId);
    const nome = v.nome ?? v.name;
    if (Number.isFinite(id) && typeof nome === 'string') nomes.set(id, { nome, tipo: String(v.category ?? v.categoria ?? v.tipo ?? v.type ?? ''), cura: Number(v.healAmount) || null });
    else for (const x of Object.values(v)) visitar(x, prof + 1);
  };
  visitar(catalogos);
  return nomes;
}

/**
 * Estoque de bolas e poções, e quanto tempo dura no gasto medido.
 * `conta`: estado do jogo. `catalogos`: { catalogoBolas, itens } do welcome. `metricas`: gasto da sessão.
 * `horasOnline`: base do gasto por hora.
 */
export function inventario(conta, catalogos = {}, metricas = {}, horasOnline = 0, agora = Date.now()) {
  const nomesBolas = new Map((catalogos.catalogoBolas ?? []).map((b) => [Number(b.id), b.nome ?? b.chave ?? `Bola ${b.id}`]));
  const nomesItens = indexarItens(catalogos.itens);
  const marcadas = new Set((conta?.automation?.ballIds ?? []).map(Number));
  // Gasto de agora (últimos 60 min, por item); sem a janela (métrica antiga), a média da sessão.
  const janelas = { bolas: gastoNaJanela(metricas, 'b', agora, horasOnline), pocoes: gastoNaJanela(metricas, 'p', agora, horasOnline), revives: gastoNaJanela(metricas, 'r', agora, horasOnline) };
  const campoDe = (mapa) => (mapa === metricas.bolas ? 'bolas' : mapa === metricas.pocoes ? 'pocoes' : mapa === metricas.revives ? 'revives' : null);
  const gastoH = (mapa, id) => {
    if (!(horasOnline > 0.03)) return null;
    const j = janelas[campoDe(mapa)];
    if (j) return j.porId[id] ?? 0;
    return numero(mapa?.[id]) / horasOnline;
  };

  const bolas = [...mapaDeQuantidades(conta?.balls)].map(([id, qtd]) => ({
    id, nome: nomesBolas.get(id) ?? `Bola ${id}`, qtd, marcada: marcadas.has(id), gastoH: gastoH(metricas.bolas, id),
  })).filter((b) => b.qtd > 0 || b.gastoH).sort((a, b) => (b.marcada - a.marcada) || (b.qtd - a.qtd));

  const itens = mapaDeQuantidades(conta?.items ?? conta?.itens);
  // Poção e revive: pela categoria do catálogo do jogo, pelo que está no automático e pelo que foi gasto.
  const usadasComoPocao = new Set([...Object.keys(metricas.pocoes ?? {}), ...(conta?.automation?.potionIds ?? [])].map(Number));
  const usadasComoRevive = new Set([...Object.keys(metricas.revives ?? {}), ...(conta?.automation?.reviveIds ?? [])].map(Number));
  const tipo = (id) => nomesItens.get(id)?.tipo ?? '';
  const ehRevive = (id) => /revive/i.test(tipo(id)) || usadasComoRevive.has(id) || /revive/i.test(nomesItens.get(id)?.nome ?? '');
  const ehPocao = (id) => !ehRevive(id) && (/heal|pocao|potion/i.test(tipo(id)) || usadasComoPocao.has(id) || /potion|po[cç][aã]o/i.test(nomesItens.get(id)?.nome ?? ''));
  const noAutomatico = new Set([...(conta?.automation?.potionIds ?? []), ...(conta?.automation?.reviveIds ?? [])].map(Number));
  const linha = (id, qtd, gastos) => ({ id, nome: nomesItens.get(id)?.nome ?? `Item ${id}`, qtd, gastoH: gastoH(gastos, id), cura: nomesItens.get(id)?.cura ?? null, automatico: noAutomatico.has(id) });
  const pocoes = [...itens].filter(([id]) => ehPocao(id)).map(([id, q]) => linha(id, q, metricas.pocoes));
  const revives = [...itens].filter(([id]) => ehRevive(id)).map(([id, q]) => linha(id, q, metricas.revives));
  // Item usado na sessão que não aparece no estoque: acabou (quantidade 0).
  for (const id of Object.keys(metricas.pocoes ?? {}).map(Number)) if (!pocoes.some((p) => p.id === id)) pocoes.push(linha(id, 0, metricas.pocoes));
  // Revive gasto que acabou (ou que está no automático do jogo e não tem na bolsa) aparece com 0.
  for (const id of [...Object.keys(metricas.revives ?? {}), ...(conta?.automation?.reviveIds ?? [])].map(Number)) if (id && !revives.some((p) => p.id === id)) revives.push(linha(id, 0, metricas.revives));
  pocoes.sort((a, b) => (b.qtd - a.qtd));

  // Duração: só o que ainda tem na bolsa e está em uso, no gasto de agora de cada um. Item que acabou
  // (o gasto dele passou para outro) não entra nem na quantidade nem no gasto.
  const duracao = (lista) => {
    const vivos = lista.filter((x) => x.qtd > 0);
    const qtd = vivos.reduce((s, x) => s + x.qtd, 0);
    const gasto = vivos.reduce((s, x) => s + (x.gastoH ?? 0), 0);
    return { qtd, gastoH: gasto || null, horasRestantes: gasto > 0 ? qtd / gasto : null };
  };
  const emUso = (lista, auto) => { const no = lista.filter((x) => x.automatico); return auto && no.length ? no : lista; };
  // Bolas: o arremesso automático usa a primeira marcada com estoque; quando ela acaba, a próxima. Cada abate
  // gasta uma bola, de qualquer tipo: a duração é o estoque das marcadas sobre os arremessos por hora de agora.
  const bolasEmUso = bolas.filter((b) => b.marcada && b.qtd > 0);
  const lancesH = janelas.bolas ? (horasOnline > 0.03 ? janelas.bolas.total : null) : bolas.reduce((s, b) => s + (b.gastoH ?? 0), 0);
  const qtdBolas = (bolasEmUso.length ? bolasEmUso : bolas).reduce((s, b) => s + b.qtd, 0);
  return {
    bolas, pocoes, revives,
    resumo: {
      bolas: { qtd: qtdBolas, gastoH: lancesH || null, horasRestantes: lancesH > 0 ? qtdBolas / lancesH : null },
      pocoes: duracao(emUso(pocoes, conta?.automation?.autoPotion !== false)),
      revives: duracao(emUso(revives, conta?.automation?.autoRevive !== false)),
    },
    temEstoque: itens.size > 0 || bolas.length > 0,
  };
}

/**
 * Todos os bônus de XP ativos agora, no formato do estado do jogo. A base (VIP, XP Boost, ranking
 * e Boost da guild) vem das funções do próprio jogo (`multXpTreinador`/`multXpPokemon`); Twitch,
 * Kick, evento e Atrasados multiplicam por cima (Pokepédia > Níveis e XP).
 */
// Nomes das partes de `bonusXp.partes` (o servidor manda o total pronto em `tr`/`pk` e a lista do que entra nele).
const NOMES_PARTES = {
  vip: 'VIP', guild: 'Ranking da guild', guildboost: 'Boost da Guild', xp: 'XP Boost', pokexp: 'XP Boost Pokémon',
  twitch: 'Bônus Twitch', kick: 'Bônus Kick', evento: 'Evento', sacrificio: 'Boost do Sacrifício',
  raid: 'Raid Gigantamax', gigantamax: 'Raid Gigantamax', bossraid: 'Boss Raid da guild', atrasados: 'Boost dos Atrasados',
};
const nomeDaParte = (id) => NOMES_PARTES[String(id ?? '').toLowerCase().replace(/[^a-z]/g, '')] ?? String(id ?? 'Bônus');

/**
 * Lê `bonusXp` como o servidor manda: { tr, pk, partes: [{ id, tr, pk, ate?, rank? }] }.
 * Devolve { tr, pk, itens, ids } ou null quando o estado não traz esse formato.
 */
export function bonusDoServidor(bonusXp, agora = Date.now()) {
  if (!bonusXp || !Array.isArray(bonusXp.partes)) return null;
  const itens = [];
  const ids = [];
  let prodTr = 1;
  let prodPk = 1;
  for (const p of bonusXp.partes) {
    if (!p || typeof p !== 'object') continue;
    const ate = numero(p.ate) || null;
    if (ate && ate <= agora) continue;
    const tr = numero(p.tr) || 1;
    const pk = numero(p.pk) || 1;
    if (tr <= 1 && pk <= 1) continue;
    ids.push(String(p.id ?? ''));
    prodTr *= tr;
    prodPk *= pk;
    const nome = nomeDaParte(p.id);
    if (tr === pk) itens.push({ nome, mult: tr, quem: 'ambos', ate });
    else {
      if (tr > 1) itens.push({ nome: pk > 1 ? `${nome} (treinador)` : nome, mult: tr, quem: 'treinador', ate });
      if (pk > 1) itens.push({ nome: tr > 1 ? `${nome} (pokémon)` : nome, mult: pk, quem: 'pokemon', ate });
    }
  }
  return { tr: numero(bonusXp.tr) || prodTr, pk: numero(bonusXp.pk) || prodPk, itens, ids };
}

export function bonusDeXp(conta, { analyser, tiposBoost = [] }, agora = Date.now()) {
  const eu = conta ?? {};
  const l = eu.loja ?? {};
  const itens = [];
  const ate = (v) => numero(v);
  // O servidor já manda os bônus somados (VIP, boosts da loja, guild, Sacrifício, Raid…): quando vier, vale ele.
  const servidor = bonusDoServidor(eu.bonusXp, agora);
  const temNoServidor = (re) => !!servidor && servidor.ids.some((id) => re.test(id));
  let baseTr;
  let basePk;
  if (servidor) {
    itens.push(...servidor.itens);
    baseTr = servidor.tr;
    basePk = servidor.pk;
  } else {
    const boost = (chave) => (agora < ate(l.boosts?.[chave]) ? numero(tiposBoost.find((b) => b.chave === chave)?.mult) || 1 : 1);
    // Só o VIP da loja: o Passe Premium (passe.vipAte) é outro produto e não dá bônus de XP.
    const vipAte = ate(l.vipAte);
    if (l.vip === true || agora < vipAte) itens.push({ nome: 'VIP', mult: analyser?.VIP_MULT_XP ?? 1.5, quem: 'ambos', ate: vipAte > agora ? vipAte : null });
    if (boost('xp') > 1) itens.push({ nome: 'XP Boost', mult: boost('xp'), quem: 'treinador', ate: ate(l.boosts.xp) });
    if (boost('pokexp') > 1) itens.push({ nome: 'XP Boost Pokémon', mult: boost('pokexp'), quem: 'pokemon', ate: ate(l.boosts.pokexp) });
    if (numero(eu.guildBonusPct) > 0) itens.push({ nome: 'Ranking da guild', mult: 1 + numero(eu.guildBonusPct) / 100, quem: 'ambos', ate: null });
    baseTr = analyser?.multXpTreinador?.(eu, agora, tiposBoost) ?? itens.filter((i) => i.quem !== 'pokemon').reduce((s, i) => s * i.mult, 1);
    basePk = analyser?.multXpPokemon?.(eu, agora, tiposBoost) ?? itens.filter((i) => i.quem !== 'treinador').reduce((s, i) => s * i.mult, 1);
    if (agora < ate(eu.guild?.boostAte)) {
      const semGuild = itens.filter((i) => i.quem !== 'treinador').reduce((s, i) => s * i.mult, 1);
      const m = basePk / semGuild;
      if (m > 1.0001) itens.push({ nome: 'Boost da Guild', mult: m, quem: 'ambos', ate: ate(eu.guild.boostAte) });
    }
  }
  const extra = { tr: 1, pk: 1 };
  const somar = (item) => {
    itens.push(item);
    if (item.quem !== 'pokemon') extra.tr *= item.mult;
    if (item.quem !== 'treinador') extra.pk *= item.mult;
  };
  // Bônus das lives, Evento e Atrasados: entram só se o servidor não os listou nas partes.
  if (!temNoServidor(/twitch|kick|live|stream/i)) {
    for (const [chave, nome] of [['twitch', 'Bônus Twitch'], ['kick', 'Bônus Kick']]) {
      const live = eu[chave];
      const ateXp = ate(live?.bonus?.xp ?? live?.bonusAte?.xp);
      if (agora < ateXp && numero(live?.pct) > 0) somar({ nome, mult: 1 + numero(live.pct) / 100, quem: 'ambos', ate: ateXp });
    }
  }
  const ev = eu.evento;
  if (ev && agora < ate(ev.terminaEm) && !temNoServidor(/event|farm/i)) {
    const tr = numero(ev.xpTreinadorPct);
    const pk = numero(ev.xpPokemonPct);
    if (tr && tr === pk) somar({ nome: 'Evento', mult: 1 + tr / 100, quem: 'ambos', ate: ate(ev.terminaEm) });
    else {
      if (pk) somar({ nome: 'Evento (pokémon)', mult: 1 + pk / 100, quem: 'pokemon', ate: ate(ev.terminaEm) });
      if (tr) somar({ nome: 'Evento (treinador)', mult: 1 + tr / 100, quem: 'treinador', ate: ate(ev.terminaEm) });
    }
  }
  // Formato antigo de `bonusXp` (sem partes): Sacrifício, Raid e afins quando vierem com multiplicador.
  if (!servidor) {
    const jaSomados = /twitch|kick|evento|event|vip|guild|atrasad|^xp$|^pokexp$|loja/i;
    for (const b of bonusDoJogo(eu.bonusXp, agora)) if (!jaSomados.test(b.nome)) somar(b);
  }
  const at = l.atrasados;
  if (at && numero(at.mult) > 1 && numero(eu.level) < numero(at.alvo) && !temNoServidor(/atras/i)) somar({ nome: 'Boost dos Atrasados', mult: numero(at.mult), quem: 'ambos', ate: null, detalhe: `até o nível ${numero(at.alvo)}` });
  return { treinador: baseTr * extra.tr, pokemon: basePk * extra.pk, itens, doServidor: !!servidor };
}

/**
 * XP medido contra o esperado: o XP por abate da hunt (sem bônus) vezes os bônus ativos.
 * `xpBase`: XP de um abate na hunt atual sem bônus. `metricas`/`horas`: o medido na sessão.
 */
export function xpDetalhado({ conta, metricas = {}, horas = 0, xpBase = null, bonus }) {
  const abates = numero(metricas.abates);
  const porAbate = (v) => (abates > 0 ? numero(v) / abates : null);
  const medido = {
    horas,
    abates,
    xpTreinador: numero(metricas.xpTreinador),
    xpPokemon: numero(metricas.xpPokemon),
    xpTreinadorH: horas > 0.03 ? numero(metricas.xpTreinador) / horas : null,
    xpPokemonH: horas > 0.03 ? numero(metricas.xpPokemon) / horas : null,
    porAbateTreinador: porAbate(metricas.xpTreinador),
    porAbatePokemon: porAbate(metricas.xpPokemon),
  };
  const esperado = xpBase ? { porAbateTreinador: xpBase * bonus.treinador, porAbatePokemon: xpBase * bonus.pokemon } : null;
  return {
    medido,
    xpBase,
    bonus,
    esperado,
    multMedido: xpBase && medido.porAbateTreinador ? { treinador: medido.porAbateTreinador / xpBase, pokemon: medido.porAbatePokemon / xpBase } : null,
    nivelTreinador: numero(conta?.level) || null,
  };
}

// ---------- horas online ----------
const dia = (t) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Soma `ms` de tempo online no dia de `agora`. `registro`: { nick: { dias: { 'AAAA-MM-DD': ms }, total } }. */
export function somarOnline(registro, nick, ms, agora = Date.now()) {
  const r = (registro[nick] ??= { dias: {}, total: 0 });
  const d = dia(agora);
  r.dias[d] = (r.dias[d] ?? 0) + ms;
  r.total += ms;
  // Guarda só os últimos 60 dias por dia (o total continua).
  const dias = Object.keys(r.dias).sort();
  for (const velho of dias.slice(0, Math.max(0, dias.length - 60))) delete r.dias[velho];
  return r;
}

export function resumoOnline(registro, nick, sessaoMs, agora = Date.now()) {
  const r = registro[nick] ?? { dias: {}, total: 0 };
  let semana = 0;
  for (let i = 0; i < 7; i++) semana += r.dias[dia(agora - i * 86_400_000)] ?? 0;
  return { sessaoMs, hojeMs: r.dias[dia(agora)] ?? 0, semanaMs: semana, totalMs: r.total };
}

// Número ou null (o `numero` de cima devolve 0 para o que falta, o que aqui enganaria: "0 diamantes").
const nn = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

const STATS = [['hp', 'HP'], ['atk', 'Ataque'], ['def', 'Defesa'], ['spAtk', 'At. especial'], ['spDef', 'Def. especial'], ['speed', 'Velocidade']];

// Progresso de nível a partir dos campos do jogo (xp total, xp do começo do nível e do próximo).
function progresso(xp, xpNivel, xpProximo, xpH) {
  const x = nn(xp);
  const ini = nn(xpNivel);
  const fim = nn(xpProximo);
  if (x == null || ini == null || fim == null || !(fim > ini)) return null;
  const falta = Math.max(0, fim - x);
  return { xp: x, xpNivel: ini, xpProximo: fim, pct: Math.min(1, Math.max(0, (x - ini) / (fim - ini))), falta, horas: xpH > 0 ? falta / xpH : null };
}

/**
 * Painel "Conta": números do treinador e do pokémon que está caçando, só do que o estado do jogo traz.
 * Calculado só quando a janela é aberta. `ritmo`: XP/h medido nesta abertura (para "próximo nível em").
 */
export function painelDaConta({ conta, ritmo = null, catalogos = {}, hunt = null, modInicial = null }) {
  const c = conta ?? {};
  const pk = (Array.isArray(c.pokemons) ? c.pokemons : []).find((p) => p.id === c.activeId) ?? null;
  const nomesItens = indexarItens(catalogos.itens);
  const n = nn;
  const pokemon = pk && {
    nome: pk.nome ?? `#${pk.speciesId}`,
    looktypes: [pk.shiny ? pk.lookShiny : null, pk.looktype].map(Number).filter((x) => x > 1), // ícone (shiny primeiro)
    tipos: Array.isArray(pk.tipos) ? pk.tipos : [],
    nivel: n(pk.level),
    shiny: !!pk.shiny,
    progresso: progresso(pk.xp, pk.xpNivel, pk.xpProximo, ritmo?.xpPokemonH),
    hp: n(pk.hp), maxHp: n(pk.maxHp),
    poder: n(pk.poder), nota: n(pk.nota), qualidade: n(pk.quality), potencia: n(pk.potencia),
    ivMedio: pk.ivs ? STATS.reduce((t, [k]) => t + (n(pk.ivs[k]) ?? 0), 0) / STATS.length : null,
    stats: STATS.map(([k, nome]) => ({ nome, valor: n(pk.stats?.[k]), iv: n(pk.ivs?.[k]), refino: k in (pk.refino ?? {}) ? n(pk.refino[k]) : null })),
    refinoTotal: n(pk.refinoTotal),
    item: pk.heldItemId != null ? (nomesItens.get(Number(pk.heldItemId))?.nome ?? `Item ${pk.heldItemId}`) : null,
    tmElemental: pk.tmElemental ?? null,
    tmAoe: !!pk.tmAoe,
    inicial: !!pk.starter,
    capturadoEm: n(pk.caughtAt),
  };
  const escalar = (v) => (typeof v === 'number' || typeof v === 'string' ? v : null);
  return {
    treinador: { nivel: n(c.level), progresso: progresso(c.xp, c.xpNivel, c.xpProximo, ritmo?.xpTreinadorH) },
    moedas: { ouro: n(c.gold), gemas: n(c.orbs), diamantes: n(c.diamonds) },
    pokemonsNaConta: Array.isArray(c.pokemons) ? c.pokemons.length : null,
    guild: { bonusPct: n(c.guildBonusPct), rank: escalar(c.guildBonusRank) },
    outlandTier: escalar(c.outlandTier),
    hunt: hunt ? { slug: c.huntSlug ?? null, nome: hunt.nome ?? c.huntSlug, nivel: hunt.nivel ?? null, xpPorAbate: hunt.xp ?? null } : (c.huntSlug ? { slug: c.huntSlug, nome: c.huntSlug } : null),
    ritmo: ritmo ? { xpTreinadorH: ritmo.xpTreinadorH, xpPokemonH: ritmo.xpPokemonH, ouroH: ritmo.ouroH } : null,
    pokemon,
    // Habilidades do Inicial: abates até o Ao2 e o TM (e quando chega, se o inicial é o ativo)
    inicial: situacaoDoInicial(c, modInicial, ritmo?.abatesH),
  };
}

// ---------- custos da caça ----------
/**
 * O que a caça gastou (bolas, poções e revives) ao preço da loja de ouro, e o lucro líquido — como o
 * painel "Sessão" do jogo (Custos e Lucro líquido). `metricas`: { ouro, bolas, pocoes, revives } da sessão.
 * Item sem preço em ouro (Beast Ball, que é de diamante) entra em `semPreco` e não soma no custo.
 */
export function custosDaSessao({ metricas = {}, catalogos = {}, horas = 0 }) {
  const bolasCat = new Map((catalogos.catalogoBolas ?? []).map((b) => [Number(b.id), b]));
  const precoItem = (id, nome) => precoDe({ kind: 'item', id, nome }, catalogos);
  // Itens do PokeIdle (ids 70000+) só estão no catálogo do welcome; o do site vem por cima.
  const itensCat = new Map([...(catalogos.itens?.itensNossos ?? []), ...(catalogos.itens?.itensDoJogo ?? [])].map((i) => [Number(i.id), i]));
  const linhas = [];
  const semPreco = [];
  const juntar = (mapa, kind) => {
    for (const [k, q] of Object.entries(mapa ?? {})) {
      const id = Number(k);
      const qtd = numero(q);
      if (!qtd) continue;
      const cat = kind === 'ball' ? bolasCat.get(id) : itensCat.get(id);
      const nome = cat?.nome ?? cat?.name ?? (kind === 'ball' ? `Bola ${id}` : `Item ${id}`);
      const preco = kind === 'ball' ? (cat?.compravel === false ? null : numero(cat?.priceGold) || null) : precoItem(id, nome);
      if (!preco) semPreco.push(nome);
      linhas.push({ kind, id, nome, qtd, preco, custo: preco ? qtd * preco : 0 });
    }
  };
  juntar(metricas.bolas, 'ball');
  juntar(metricas.pocoes, 'item');
  juntar(metricas.revives, 'item');
  linhas.sort((a, b) => b.custo - a.custo);
  const custo = linhas.reduce((s, l) => s + l.custo, 0);
  const ouro = numero(metricas.ouro);
  const porHora = (v) => (horas > 0.03 ? v / horas : null);
  return { linhas, semPreco, custo, ouro, lucro: ouro - custo, custoH: porHora(custo), ouroH: porHora(ouro), lucroH: porHora(ouro - custo), horas };
}

// ---------- bônus de XP que o jogo manda em `bonusXp` (Sacrifício, Raid Gigantamax…) ----------
const NOMES_BONUS_XP = { sacrificio: 'Boost do Sacrifício', raid: 'Raid Gigantamax', gigantamax: 'Raid Gigantamax', bossraid: 'Boss Raid da guild', prey: 'Prey' };
const nomeDoBonus = (k) => NOMES_BONUS_XP[String(k).toLowerCase().replace(/[^a-z]/g, '')] ?? String(k);

/**
 * Lê `bonusXp` sem chutar: só entra o que vier com multiplicador (mult > 1 ou pct) e, se tiver, o fim.
 * Formatos aceitos: [{ nome|chave|tipo, mult|pct, ate|fim|expira }] ou { chave: { mult|pct, ate|fim } }.
 * Um formato que o hub não reconhece devolve [] (o planejador segue só com o que conhece).
 */
export function bonusDoJogo(bonusXp, agora = Date.now()) {
  if (!bonusXp || typeof bonusXp !== 'object') return [];
  const entradas = Array.isArray(bonusXp) ? bonusXp.map((v, i) => [v?.nome ?? v?.chave ?? v?.tipo ?? `bonus${i}`, v]) : Object.entries(bonusXp);
  const saida = [];
  for (const [chave, v] of entradas) {
    if (!v || typeof v !== 'object') continue;
    const mult = Number(v.mult) > 1 ? Number(v.mult) : Number(v.pct) > 0 ? 1 + Number(v.pct) / 100 : null;
    if (!mult || mult > 20) continue;
    const ate = numero(v.ate ?? v.fim ?? v.expira ?? v.ateMs) || null;
    if (ate && ate <= agora) continue;
    const quem = v.quem === 'treinador' || v.quem === 'pokemon' ? v.quem : 'ambos';
    saida.push({ nome: nomeDoBonus(v.nome ?? chave), mult, quem, ate });
  }
  return saida;
}

/**
 * Bônus que o hub não identificou: o XP medido por abate dividido pelo esperado (base da hunt × bônus da
 * lista), nos últimos abates da hunt atual. Só com 150 abates ou mais nessa hunt e diferença acima de 5%.
 * Devolve o item para a lista de bônus, ou null.
 */
export function bonusNaoIdentificado({ medido, xpBase, bonusTreinador, minAbates = 150 }) {
  if (!xpBase || !(medido?.abates >= minAbates) || !(bonusTreinador > 0)) return null;
  const porAbate = medido.xpTreinador / medido.abates;
  const r = porAbate / (xpBase * bonusTreinador);
  if (!(r > 1.05) || r > 20) return null;
  return { nome: 'Bônus que o hub não identificou', mult: Math.round(r * 1000) / 1000, quem: 'ambos', ate: null, detalhe: 'medido pelo XP de cada abate (Sacrifício, Raid ou Prey, por exemplo)' };
}

// ---------- nota N= das capturas (fórmula do próprio jogo: shared/nota-pokemon.mjs) ----------
/**
 * A nota de 0 a 10 do jeito da Calculadora do jogo: força de nascimento dentro da espécie (IV de cada
 * stat, qualidade, potência e shiny). Usa o `notaDePokemon` do módulo do jogo. Lendário e Mítico não têm
 * nota (o ×4 passa do topo da régua): devolve 'glitch'. Sem IVs ou sem o módulo: null.
 */
export function notaDaCaptura(c, { mod, especies } = {}) {
  if (c?.nota != null) return c.nota;
  if (!c?.ivs || !mod?.nota?.notaDePokemon) return null;
  if (mod.mistico?.ehLendarioOuMitico?.(c.speciesId)) return 'glitch';
  const esp = especies?.get?.(Number(c.speciesId)) ?? null;
  if (!esp) return null;
  try {
    const n = mod.nota.notaDePokemon({ ivs: c.ivs, quality: c.qualidade, potencia: c.potencia, shiny: !!c.shiny }, esp);
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}
