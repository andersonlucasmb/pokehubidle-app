// "Onde caçar?": junta o que o jogo manda no welcome (hunts e constantes de combate), o pokémon da
// conta e os dados públicos do jogo, e roda o motor do hub.

import { carregarJogo, carregarTabelaDeMapas } from './jogo-online.js';
import { chancesDaHunt, prepararCaptura, ranquear } from './motor.js';
import { efeitosDoPreyDaConta, resumoDoPrey } from './prey.js';

// Prey de hoje da conta (lista vazia sem o módulo do jogo, sem cartela ou se algo falhar: nunca derruba a conta).
function preyDaConta(conta, jogo, agora) {
  const chaveDoDia = jogo?.mod?.sazonal?.chaveDoDiaSazonal ?? jogo?.mod?.torre?.chaveDoDiaTorre;
  return efeitosDoPreyDaConta(conta, jogo?.mod?.prey, chaveDoDia, agora);
}
import { ehHuntOutland, infoOutland, rarosPorHora } from './outland.js';
import { temAo2 } from '../inicial.js';

const STATS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
const BASE = { hp: 'baseHp', atk: 'baseAtk', def: 'baseDef', spAtk: 'baseSpAtk', spDef: 'baseSpDef', speed: 'baseSpeed' };
const SENSIVEL = /token|sess|senha|pass|email|mail|ip$|^ip|cookie|auth|segredo|secret|chave/i;

const primeiro = (o, ...nomes) => { for (const n of nomes) if (o?.[n] != null) return o[n]; return undefined; };
const numero = (v) => (Number.isFinite(Number(v)) ? Number(v) : undefined);

// Acha, em qualquer profundidade, o primeiro valor com uma destas chaves.
function procurar(o, chaves, profundidade = 0, vistos = new Set()) {
  if (!o || typeof o !== 'object' || profundidade > 6 || vistos.has(o)) return undefined;
  vistos.add(o);
  for (const k of chaves) if (o[k] != null) return o[k];
  for (const v of Object.values(o)) {
    const achado = procurar(v, chaves, profundidade + 1, vistos);
    if (achado !== undefined) return achado;
  }
  return undefined;
}

// A lista de hunts do welcome: um array de objetos com slug e espécies.
function acharHunts(o, profundidade = 0, vistos = new Set()) {
  if (!o || typeof o !== 'object' || profundidade > 6 || vistos.has(o)) return null;
  vistos.add(o);
  if (Array.isArray(o)) {
    const ex = o.find((x) => x && typeof x === 'object');
    if (ex && (ex.slug || ex.id) && Array.isArray(ex.especies ?? ex.spawns ?? ex.pokemons ?? ex.mobs)) return o;
    return null;
  }
  if (Array.isArray(o.hunts)) { const h = acharHunts(o.hunts, profundidade + 1, vistos); if (h) return h; }
  for (const v of Object.values(o)) {
    const h = acharHunts(v, profundidade + 1, vistos);
    if (h) return h;
  }
  return null;
}

export function normalizarHunts(lista) {
  return (lista ?? []).map((h) => ({
    slug: String(primeiro(h, 'slug', 'id', 'key')),
    nome: primeiro(h, 'nome', 'name', 'titulo') ?? String(primeiro(h, 'slug', 'id')),
    regiao: primeiro(h, 'regiao', 'region', 'area') ?? null,
    ...(primeiro(h, 'area') ? { area: primeiro(h, 'area') } : {}), // 'outland' nas hunts da Outland
    nivel: numero(primeiro(h, 'nivel', 'level', 'lvl')) ?? 1,
    totalSpawns: numero(primeiro(h, 'totalSpawns')),
    especies: (primeiro(h, 'especies', 'spawns', 'pokemons', 'mobs') ?? []).map((e) => ({
      pokeId: numero(primeiro(e, 'pokeId', 'speciesId', 'especieId', 'id')),
      pontos: numero(primeiro(e, 'pontos', 'points', 'peso', 'weight', 'count')) ?? 1,
    })).filter((e) => e.pokeId != null),
  })).filter((h) => h.slug && h.especies.length);
}

export function constantesDoWelcome(m) {
  return {
    tabelaTipos: procurar(m, ['tabelaTipos']),
    ampliacaoHunt: numero(procurar(m, ['ampliacaoHunt'])),
    multHpSelvagem: numero(procurar(m, ['multHpSelvagem'])),
    multDanoSelvagem: numero(procurar(m, ['multDanoSelvagem'])),
  };
}

/** Os pokémon da conta, do estado do jogo: { id, speciesId, level, ... } como vierem. */
export function pokemonsDaConta(conta) {
  const p = conta?.pokemons;
  const lista = Array.isArray(p) ? p : p && typeof p === 'object' ? Object.values(p) : [];
  return lista.filter((x) => x && typeof x === 'object');
}

/**
 * O pokémon no formato do motor. Se o estado já traz os stats, valem eles; senão, a fórmula de stats
 * do jogo (Pokepédia > Stats, com as tabelas de nota-pokemon.mjs):
 *   stat = arred((base + refino + 2×IV) × nível/100 × qualidade^expoente × potência × shiny × lendário)
 */
export function pokemonParaMotor(p, especies, mod) {
  const speciesId = numero(primeiro(p, 'speciesId', 'pokeId', 'especieId', 'especie'));
  const level = numero(primeiro(p, 'level', 'nivel', 'lvl')) ?? 1;
  const esp = especies.get(speciesId);
  if (!esp) return { erro: `espécie ${speciesId ?? '?'} não está no catálogo` };
  const ivsBrutos = primeiro(p, 'ivs', 'iv', 'IVs') ?? {};
  const ivs = Object.fromEntries(STATS.map((k) => [k, numero(ivsBrutos[k]) ?? 16]));
  const prontos = primeiro(p, 'stats', 'atributos');
  let stats;
  let origem;
  if (prontos && STATS.every((k) => numero(prontos[k]) > 0)) {
    stats = Object.fromEntries(STATS.map((k) => [k, Number(prontos[k])]));
    origem = 'jogo';
  } else {
    const nota = mod.nota;
    const limitar = (v, a, b) => Math.min(b, Math.max(a, v));
    const q = limitar(numero(primeiro(p, 'quality', 'qualidade', 'q')) ?? 1, nota.QUALIDADE_MIN, nota.QUALIDADE_MAX);
    const potencia = limitar(numero(primeiro(p, 'potencia', 'potency', 'pot', 'power')) ?? nota.POTENCIA_MIN, nota.POTENCIA_MIN, nota.POTENCIA_MAX);
    const lendario = !!mod.mistico?.ehLendarioOuMitico?.(esp.pokeId);
    const mult = nota.multDeNascenca(potencia, !!p.shiny, lendario);
    const refino = primeiro(p, 'refino', 'refinos', 'treino') ?? {};
    stats = {};
    for (const k of STATS) {
      const iv = limitar(Math.round(ivs[k]), nota.IV_POR_STAT.min, nota.IV_POR_STAT.max);
      stats[k] = Math.round(((esp[BASE[k]] ?? 0) + (numero(refino[k]) ?? 0) + 2 * iv) * level / 100 * Math.pow(q, nota.EXPO_QUALIDADE[k]) * mult);
    }
    origem = 'formula';
  }
  return {
    id: primeiro(p, 'id', 'uid', '_id'),
    speciesId, level, stats, ivs, origem,
    nome: primeiro(p, 'apelido', 'nickname') ?? esp.name,
    especie: esp.name,
    shiny: !!p.shiny,
  };
}

// Para o diagnóstico: a forma dos dados, sem nada que pareça credencial.
export function semSensiveis(o, profundidade = 0) {
  if (Array.isArray(o)) return o.slice(0, 3).map((x) => semSensiveis(x, profundidade + 1));
  if (!o || typeof o !== 'object') return o;
  if (profundidade > 4) return '…';
  return Object.fromEntries(Object.entries(o).filter(([k]) => !SENSIVEL.test(k)).map(([k, v]) => [k, semSensiveis(v, profundidade + 1)]));
}

export class ConsultaDeHunt {
  constructor({ armazem, buscar, log = () => {} }) {
    this.armazem = armazem;
    this.buscar = buscar;
    this.log = log;
    this.porConta = new Map(); // nick -> { hunts, consts, em }
    this.jogo = null;
    this.carregando = null;
    this.cache = new Map();
  }

  guardarWelcome(nick, mensagem) {
    const hunts = normalizarHunts(acharHunts(mensagem));
    const consts = constantesDoWelcome(mensagem);
    const m = mensagem ?? {};
    // Catálogos que o painel usa: nomes de bolas e itens, boosts da loja, captura e Shiny.
    const catalogos = {
      catalogoBolas: Array.isArray(m.catalogoBolas) ? m.catalogoBolas : [],
      itens: { itensCompraveis: m.itensCompraveis, itensNossos: m.itensNossos, itensTipos: m.itensTipos, pedrasEvolucao: m.pedrasEvolucao },
      tiposBoost: Array.isArray(m.tiposBoost) ? m.tiposBoost : [],
      captura: m.captura && typeof m.captura === 'object' ? m.captura : null,
      chanceShiny: Number(m.chanceShiny) || null,
      shinyLooks: m.shinyLooks ? { ...m.shinyLooks, ...(m.shinyLooksOutland ?? {}) } : null,
      // Outland: a escada de degraus e as chances dos drops raros por abate.
      outland: {
        tiers: Array.isArray(m.outlandTiers) ? m.outlandTiers : null,
        chanceBossToken: Number(m.chanceBossToken) || null,
        fragChave: Number(m.casas?.fragmento?.chanceDrop) || null,
        fragShiny: Number(m.shinyStone?.chanceDrop) || null,
        fragBicicleta: Number(m.bicicletas?.fragmento?.chanceDrop) || null,
      },
    };
    this.porConta.set(nick, { hunts, consts, catalogos, em: Date.now(), formaWelcome: Object.keys(m) });
    this.cache.clear();
    this.log(`Onde caçar: ${hunts.length} hunts recebidas do jogo${consts.tabelaTipos ? '' : ' (sem a tabela de tipos)'}`);
  }

  catalogos(nick) {
    const c = this.porConta.get(nick)?.catalogos ?? {};
    // Os nomes dos itens vêm do catálogo do jogo (assets/items.json), por cima dos do welcome.
    return this.jogo?.itens?.length ? { ...c, itens: { ...(c.itens ?? {}), itensDoJogo: this.jogo.itens } } : c;
  }

  /** XP de um abate na hunt (sem bônus), pela fórmula do jogo. */
  xpBaseDaHunt(nick, slug) {
    const h = this.porConta.get(nick)?.hunts.find((x) => x.slug === slug);
    if (!h || !this.jogo?.mod?.recompensa) return null;
    return { nivel: h.nivel, nome: h.nome, xp: this.jogo.mod.recompensa.xpPorDerrota(h, h.nivel, null) };
  }

  async dadosDoJogo() {
    if (this.jogo) return this.jogo;
    this.carregando ??= Promise.all([carregarJogo({ armazem: this.armazem, buscar: this.buscar }), carregarTabelaDeMapas({ armazem: this.armazem, buscar: this.buscar })])
      .then(([j, tabela]) => {
        this.jogo = { ...j, tabelaDeMapas: tabela };
        this.log(`Onde caçar: catálogo do jogo carregado (${j.especies.size} espécies)${tabela ? `, tempo por mapa de ${Object.keys(tabela.mapas).length} mapas` : ', sem a tabela de tempo por mapa'}`);
        return this.jogo;
      })
      .finally(() => { this.carregando = null; });
    return this.carregando;
  }

  /**
   * Chance de captura e de Shiny agora, na hunt em que a conta está, com os boosts que estão valendo
   * (Capture Boost e Secret Lure da loja/VIP/Passe, e os +% das lives) e o que foi medido nesta abertura.
   */
  async chancesAgora({ nick, conta, metricas = null, agora = Date.now() }) {
    const doWelcome = this.porConta.get(nick);
    if (!doWelcome?.hunts?.length) return { erro: 'O jogo ainda não mandou a lista de hunts.' };
    const jogo = await this.dadosDoJogo();
    const cat = doWelcome.catalogos ?? {};
    const mod = { capturaDegrau: jogo.mod.capturaDegrau };
    const boosts = { captura: [], shiny: [] };
    const tipos = Array.isArray(cat.tiposBoost) ? cat.tiposBoost : [];
    for (const chave of ['captura', 'shiny']) {
      const ate = Number(conta?.loja?.boosts?.[chave]) || 0;
      if (agora < ate) {
        const t = tipos.find((b) => b.chave === chave);
        boosts[chave].push({ nome: t?.nome ?? (chave === 'captura' ? 'Capture Boost' : 'Secret Lure'), mult: Number(t?.mult) || 2, ate, origem: 'loja' });
      }
    }
    const bonusLive = (tipo) => ['twitch', 'kick'].reduce((m, p) => {
      const live = conta?.[p];
      const ate = Number(live?.bonus?.[tipo] ?? live?.bonusAte?.[tipo]) || 0;
      if (agora < ate && Number(live?.pct) > 0) {
        boosts[tipo].push({ nome: `${p === 'twitch' ? 'Twitch' : 'Kick'} +${Number(live.pct)}%`, mult: 1 + Number(live.pct) / 100, ate, origem: p });
        return m * (1 + Number(live.pct) / 100);
      }
      return m;
    }, 1);
    const multLiveCaptura = bonusLive('captura');
    const prey = preyDaConta(conta, jogo, agora);
    const multLiveShiny = bonusLive('shiny');
    // A bola mais arremessada nesta abertura é a que o jogo está usando de fato.
    const bolaUsadaId = Object.entries(metricas?.bolas ?? {}).sort((x, y) => (Number(y[1]) || 0) - (Number(x[1]) || 0))[0]?.[0] ?? null;
    const cap = prepararCaptura({
      bolas: cat.catalogoBolas ?? [], constantes: { captura: cat.captura, tiposBoost: cat.tiposBoost }, chanceShiny: cat.chanceShiny,
      shinyLooks: cat.shinyLooks, conta, hunts: doWelcome.hunts, mod, agora, multExtraCaptura: multLiveCaptura, multExtraShiny: multLiveShiny, bolaUsadaId, prey,
    });
    if (!cap) return { erro: 'O jogo ainda não mandou o catálogo de bolas.' };
    const h = doWelcome.hunts.find((x) => x.slug === conta?.huntSlug) ?? null;
    const hunt = h ? chancesDaHunt({ h, especies: jogo.especies, cap, mod }) : null;
    // Medido nesta abertura: bolas arremessadas, capturas e Shiny vistos.
    const bolas = Object.values(metricas?.bolas ?? {}).reduce((s, q) => s + (Number(q) || 0), 0);
    const medido = bolas > 0 ? { bolas, capturas: Number(metricas?.capturas) || 0, shiniesVistos: Number(metricas?.shiniesVistos) || 0, captura: (Number(metricas?.capturas) || 0) / bolas } : null;
    return {
      hunt: h ? { slug: h.slug, nome: h.nome ?? h.slug, ...hunt } : null,
      bola: cap.bola, catchRate: cap.catchRate,
      multCaptura: cap.multCaptura, multShiny: cap.multShiny,
      chanceShinyBase: cap.chanceShiny,
      boosts,
      prey: resumoDoPrey(prey, jogo.especies),
      medido,
    };
  }

  /**
   * Ranking dos pokémons da conta para farm: para cada um (o ativo, os da equipe e os de maior nível, até
   * `limite`), a melhor hunt liberada em XP/h e a melhor em ouro/h, com o mesmo motor do Onde caçar.
   * `aoPokemon(feitos, total)` deixa quem chama mostrar o progresso.
   */
  async ranking({ nick, conta, limite = 20, medidor = null, metricas = null, aoPokemon = null, aoPasso = null }) {
    const jogo = await this.dadosDoJogo();
    const ativo = conta?.activeId;
    const candidatos = pokemonsDaConta(conta).map((p) => ({ p, m: pokemonParaMotor(p, jogo.especies, jogo.mod) })).filter((x) => !x.m.erro)
      .sort((a, b) => ((b.m.id === ativo) - (a.m.id === ativo)) || ((b.p.slot != null) - (a.p.slot != null)) || (b.m.level - a.m.level))
      .slice(0, limite);
    const linhas = [];
    for (let i = 0; i < candidatos.length; i++) {
      const { p, m } = candidatos[i];
      aoPokemon?.(i, candidatos.length);
      const xp = await this.consultar({ nick, conta, pokemonId: m.id, ordem: 'xp', medidor, metricas, aoPasso });
      if (xp.erro) return { erro: xp.erro };
      const ouro = await this.consultar({ nick, conta, pokemonId: m.id, ordem: 'ouro', medidor, metricas, aoPasso });
      const bx = xp.linhas?.[0] ?? null;
      const bo = ouro.linhas?.[0] ?? null;
      linhas.push({
        id: m.id, nome: m.nome, especie: m.especie, nivel: m.level, shiny: !!m.shiny, tipos: xp.pokemon?.tipos ?? [],
        looktypes: [p.shiny ? p.lookShiny : null, p.looktype].map(Number).filter((x) => x > 1),
        ativo: m.id != null && m.id === ativo, equipe: p.slot != null, inicial: !!p.starter,
        melhorXp: bx ? { slug: bx.slug, nome: bx.nome, xpH: bx.xpH, abatesH: bx.abatesH, ouroH: bx.ouroH, umHit: !!bx.umHit } : null,
        melhorOuro: bo ? { slug: bo.slug, nome: bo.nome, ouroH: bo.ouroH } : null,
        agora: m.id === ativo && xp.atual ? { nome: xp.atual.nome, xpH: xp.atual.xpH } : null,
      });
    }
    aoPokemon?.(candidatos.length, candidatos.length);
    linhas.sort((a, b) => (b.melhorXp?.xpH ?? 0) - (a.melhorXp?.xpH ?? 0));
    return { linhas, total: pokemonsDaConta(conta).length, limite };
  }

  /** O que a tela precisa para montar a escolha: os pokémon da conta e o ativo. */
  async opcoes(nick, conta) {
    const jogo = await this.dadosDoJogo();
    const ativo = conta?.activeId;
    return pokemonsDaConta(conta).map((p) => {
      const m = pokemonParaMotor(p, jogo.especies, jogo.mod);
      return m.erro ? null : { id: m.id, nome: m.nome, especie: m.especie, nivel: m.level, shiny: m.shiny, ativo: m.id != null && m.id === ativo };
    }).filter(Boolean).sort((a, b) => (b.ativo - a.ativo) || (b.nivel - a.nivel));
  }

  /**
   * Ranking para um pokémon da conta. `pokemonId` nulo = o ativo.
   * Devolve { pokemon, linhas (ordenadas), atual (a linha da hunt de agora), avisos }.
   */
  async consultar({ nick, conta, pokemonId = null, ordem = 'xp', aoPasso = null, agora = Date.now(), medidor = null, metricas = null }) {
    const doWelcome = this.porConta.get(nick);
    if (!doWelcome?.hunts?.length) return { erro: 'O jogo ainda não mandou a lista de hunts. Ela chega quando a conta conecta; tente de novo em alguns segundos.' };
    if (!doWelcome.consts.tabelaTipos) return { erro: 'O jogo não mandou a tabela de tipos nesta conexão; sem ela a conta de dano sai errada.' };
    const jogo = await this.dadosDoJogo();
    const todos = pokemonsDaConta(conta);
    const id = pokemonId ?? conta?.activeId;
    const bruto = todos.find((p) => primeiro(p, 'id', 'uid', '_id') === id) ?? todos[0];
    if (!bruto) return { erro: 'Não achei pokémon na conta.' };
    const pk = pokemonParaMotor(bruto, jogo.especies, jogo.mod);
    if (pk.erro) return { erro: pk.erro };
    const nivelTreinador = numero(conta?.level) ?? Infinity;
    const mod = { cooldown: jogo.mod.cooldown, recompensa: jogo.mod.recompensa, tipos: jogo.mod.tipos, capturaDegrau: jogo.mod.capturaDegrau };
    // Bônus de captura e Shiny das lives (Twitch/Kick) entram por cima dos boosts da loja.
    const bonusLive = (tipo) => ['twitch', 'kick'].reduce((m, p) => {
      const live = conta?.[p];
      const ate = Number(live?.bonus?.[tipo] ?? live?.bonusAte?.[tipo]) || 0;
      return agora < ate && Number(live?.pct) > 0 ? m * (1 + Number(live.pct) / 100) : m;
    }, 1);
    const cat = doWelcome.catalogos ?? {};
    const prey = preyDaConta(conta, jogo, agora);
    // A mesma bola da aba Capturas: a mais arremessada nesta abertura (sem medição, a marcada no automático).
    const bolaUsadaId = Object.entries(metricas?.bolas ?? {}).sort((x, y) => (Number(y[1]) || 0) - (Number(x[1]) || 0))[0]?.[0] ?? null;
    const captura = prepararCaptura({
      bolas: cat.catalogoBolas ?? [], constantes: { captura: cat.captura, tiposBoost: cat.tiposBoost }, chanceShiny: cat.chanceShiny,
      shinyLooks: cat.shinyLooks, conta, hunts: doWelcome.hunts, mod, agora, multExtraCaptura: bonusLive('captura'), multExtraShiny: bonusLive('shiny'), bolaUsadaId, prey,
    });
    // Tipo do dia (diaSazonal.tipo, enquanto vale) e o Shield do Novato, como o cliente do jogo calcula.
    const ds = conta?.diaSazonal;
    const tipoDoDia = ds?.tipo && (!Number(ds.fim) || agora < Number(ds.fim)) ? String(ds.tipo) : null;
    const sazonal = tipoDoDia && jogo.mod.sazonal ? {
      tipo: tipoDoDia,
      escudo: !!jogo.mod.sazonal.escudoSazonal?.(conta?.level, conta?.loja?.alvoAtrasados),
      mult: jogo.mod.sazonal.multDanoSazonal,
    } : null;
    // Ao2 do inicial: 2 alvos por golpe fora da Outland.
    const deOutland = new Set(doWelcome.hunts.filter((h) => ehHuntOutland(h, jogo.mod.outland?.isOutlandPokeId)).map((h) => h.slug));
    const ao2 = temAo2(bruto, jogo.mod.inicial) ? { alvos: Number(jogo.mod.inicial?.AOE_INICIAL_MAX_ALVOS) || 2, foraDe: deOutland } : null;
    const chave = JSON.stringify([nick, pk.speciesId, pk.level, pk.stats, nivelTreinador, doWelcome.em, captura && [captura.bola.id, captura.multCaptura, captura.multShiny], sazonal && [sazonal.tipo, sazonal.escudo], prey.map((e) => [e.pk, e.bonus, e.valor]), ao2?.alvos ?? 0]);
    let r = this.cache.get(chave);
    if (!r) {
      r = await ranquear({ pokemon: pk, especies: jogo.especies, hunts: doWelcome.hunts, consts: doWelcome.consts, mod, nivelTreinador, tabelaDeMapas: jogo.tabelaDeMapas, captura, sazonal, prey, ao2, aoPasso });
      this.cache.set(chave, r);
      if (this.cache.size > 12) this.cache.delete(this.cache.keys().next().value);
    }
    const campo = { ouro: 'ouroH', shiny: 'shinyH', outland: 'abatesH' }[ordem] ?? 'xpH';
    // Outland: só as hunts de lá, na ordem dos abates/h (cada abate tem a mesma chance de drop raro em
    // qualquer hunt da Outland; mais abates, mais drops), com os drops raros por hora da conta.
    const emOutland = ordem === 'outland';
    const outland = deOutland.size ? infoOutland({ conta, cat, agora }) : null;
    // Ajuste pelo ritmo real: o hub mede os abates/h da hunt de agora com o pokémon ativo. A razão entre o
    // medido e o estimado entra em todas as linhas (é o que o jogo tem a mais ou a menos que o modelo:
    // arremesso de bola, poção, caminhada real). Multiplica tudo igual, então a ordem não muda.
    const atualSlug = conta?.huntSlug ?? null;
    const atualModelo = r.linhas.find((l) => l.slug === atualSlug && !l.inviavel);
    const medida = medidor && atualSlug ? medidor(atualSlug, conta?.activeId) : null;
    let ajuste = null;
    if (medida?.pronto && atualModelo?.abatesH > 0) {
      const fator = medida.abatesH / atualModelo.abatesH;
      ajuste = { fator, aplicado: fator >= 0.5 && fator <= 1.5, abatesHMedido: medida.abatesH, abatesHModelo: atualModelo.abatesH, abates: medida.abates, minutos: medida.minutos, mesmoPokemon: (pokemonId ?? conta?.activeId) === conta?.activeId };
    } else if (medida) {
      ajuste = { aplicado: false, coletando: true, abates: medida.abates, minutos: medida.minutos };
    }
    const f = ajuste?.aplicado ? ajuste.fator : 1;
    const ajustar = (l) => (f === 1 || l.inviavel ? l : { ...l, abatesH: l.abatesH * f, xpH: l.xpH * f, ouroH: l.ouroH * f, capturasH: l.capturasH * f, shinyH: l.shinyH * f });
    const comRaros = (l) => (outland && deOutland.has(l.slug) && !l.inviavel ? { ...l, outland: true, raros: rarosPorHora(l.abatesH, outland) } : l);
    const todas = r.linhas.map(ajustar).map(comRaros);
    const linhas = (emOutland ? todas.filter((l) => deOutland.has(l.slug)) : todas).sort((a, b) => (b[campo] - a[campo]) || (a.nivel - b.nivel));
    const liberadas = linhas.filter((l) => l.liberada && !l.inviavel);
    const atual = todas.find((l) => l.slug === atualSlug) ?? null;
    const posicaoAtual = atual ? liberadas.findIndex((l) => l.slug === atualSlug) + 1 : null;
    const avisos = [];
    if (pk.origem === 'formula') avisos.push('Stats calculados pela fórmula do jogo a partir de IV, qualidade e potência.');
    if (ao2) avisos.push('Este é o inicial com o Ao2: fora da Outland, cada golpe acerta o alvo e mais 1 selvagem colado nele. A conta usa o teto (2 abates por golpe); na hunt de agora, o ritmo medido corrige para o que ela dá de fato.');
    const tabela = jogo.tabelaDeMapas;
    return {
      pokemon: { ...pk, golpes: r.pokemon.golpes, tipos: r.pokemon.tipos },
      ordem, nivelTreinador: Number.isFinite(nivelTreinador) ? nivelTreinador : null,
      total: linhas.length, liberadas: liberadas.length,
      linhas: liberadas.slice(0, 15),
      bloqueadas: linhas.filter((l) => !l.liberada && !l.inviavel).slice(0, 5),
      atual: atual ? { ...atual, posicao: posicaoAtual } : null,
      captura: captura ? { bola: captura.bola, multCaptura: captura.multCaptura, multShiny: captura.multShiny, chanceShiny: captura.chanceShiny } : null,
      tempoPorMapa: tabela ? { mapas: Object.keys(tabela.mapas).length, versao: tabela.versaoDoJogo, geradoEm: tabela.geradoEm } : null,
      sazonal: sazonal ? { tipo: sazonal.tipo, escudo: sazonal.escudo } : null,
      prey: resumoDoPrey(prey, jogo.especies),
      outland: emOutland ? (outland ? { ...outland, hunts: deOutland.size } : { semHunts: true }) : null,
      // A Outland da conta, como o jogo escreve nas hunts de lá ("Furious Scyther · Outland 3 · nível 150").
      outlandConta: outland?.escolhido ? { rotulo: outland.escolhido.rotulo, mult: outland.escolhido.mult } : null,
      ajuste,
      avisos,
    };
  }

  // Diagnóstico: a forma do welcome e do pokémon ativo (sem credenciais), para conferir os nomes dos campos.
  diagnostico(nick, conta) {
    const w = this.porConta.get(nick);
    const todos = pokemonsDaConta(conta);
    const ativo = todos.find((p) => primeiro(p, 'id', 'uid', '_id') === conta?.activeId) ?? todos[0];
    return {
      welcome: w ? { chaves: w.formaWelcome, hunts: w.hunts.length, huntExemplo: w.hunts[0], consts: { ...w.consts, tabelaTipos: w.consts.tabelaTipos ? Object.keys(w.consts.tabelaTipos).length + ' tipos' : null } } : null,
      activeId: conta?.activeId ?? null,
      level: conta?.level ?? null,
      huntSlug: conta?.huntSlug ?? null,
      pokemonAtivo: semSensiveis(ativo),
      camposDosPokemons: [...new Set(todos.flatMap((p) => Object.keys(p)))].filter((k) => !SENSIVEL.test(k)),
      jogoCarregado: !!this.jogo,
    };
  }
}
