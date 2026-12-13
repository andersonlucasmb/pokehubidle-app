// Motor de hunt do hub: para um pokémon, estima abates/h, XP/h e ouro/h em cada hunt do jogo.
//
// Escrito para o hub, sem dependência de Node nem de navegador: recebe tudo pronto.
//   especies: Map pokeId -> espécie do catálogo do jogo (stats-base, tipos, golpes)
//   hunts:    [{ slug, nome, regiao, nivel, especies: [{ pokeId, pontos }] }] (vêm no welcome)
//   consts:   { tabelaTipos, ampliacaoHunt, multHpSelvagem, multDanoSelvagem } (vêm no welcome)
//   mod:      módulos públicos do jogo: cooldown (recarga com Speed), recompensa (XP e ouro por abate),
//             tipos (efetividade)
//
// Regras de combate (Pokepédia do jogo, capítulo Combate):
//   dano = ((2×nível/5 + 2) × poder × ATK/DEF / 50 + 2) × STAB 1,5 × efetividade × aleatório(0,85–1,00)
//   intervalo mínimo entre golpes: 0,9 s (−10 ms por ponto de IV de Speed, piso 0,4 s)
//   sem golpe pronto, sai a Investida (poder 30, recarga 2 s, mesmo desconto do IV de Speed)
//   HP de combate do selvagem = máx(24, arred(hp × 12)) × multiplicador do servidor
// Na hunt o servidor amplia a vantagem de tipo (×1,5 sobre o que passa de 1).
//
// Ritmo do mapa: entre um abate e o próximo o herói anda. A ordem de preferência para esse tempo é:
//   1. o que o hub MEDIU nessa hunt com a sua conta (`ritmoMedido`);
//   2. o tempo do mapa da tabela tirada do simulador do jogo (`tabelaDeMapas`, publicada pelo pokeidleguide.io);
//   3. o típico dos mapas (3,41 s por abate de quem mata com um golpe).
// Quanto mais longa a luta, menos ele anda (o bando vem até ele), até um piso de ~1,4 s.
//
// Dia sazonal (shared/dia-sazonal.mjs): às 18:00 de Brasília o servidor sorteia um tipo; quem é dele bate ×2
// e o selvagem dele aguenta ×4 (o dano que leva cai para ¼). Com o Shield do Novato (treinador abaixo do
// alvo dos Atrasados), o selvagem do tipo apanha e bate como num dia comum; o seu pokémon segue com o ×2.
//
// Captura e Shiny/h: cada selvagem caído leva uma bola (arremesso automático em todo corpo).
//   chance = entre piso e teto( base × (eficiência da bola ÷ fator) × 1,4 )
//   fator = o do degrau evolutivo da espécie (teto de captura) ou, para lendário/mítico, o do preço
//   Shiny/h = abates/h × chance de captura × chance de Shiny (só espécies com arte Shiny)

import { extrasDeSpawnPrey, idAtual, multCapturaPrey, multDanoPrey, multDefesaPrey } from './prey.js';

export const REGRAS = Object.freeze({
  aleatorioMedio: 0.925,
  stab: 1.5,
  intervaloMs: 900,
  pisoIntervaloMs: 400,
  msPorIvSpeed: 10,
  investidaPoder: 30,
  investidaRecargaMs: 2000,
  poderMinimo: 15,
  hpMult: 12,
  hpMin: 24,
  ivSelvagem: 16, // o selvagem sorteia IV de 1 a 32; para ataque e defesa vale a média
  intervaloSelvagemS: 1.4,
});

export const RITMO = Object.freeze({
  sPorAbateTipico: 3.41,
  caminhadaFracao: 0.83, // parte do tempo do mapa que é caminhada
  caminhadaPisoS: 1.41, // o mínimo de caminhada com luta longa
  caminhadaTauS: 2.8,
  respawnS: 3, // morrer → voltar
  corridaVoltaS: 20.6 * 0.51, // a corrida de volta depois de morrer
  amostrasHp: 16, // abates simulados por espécie (IV de HP espalhado de 1 a 32)
  maxGolpesPorAbate: 3000,
  // Ondas (Hunt Analyser do jogo: MS_ONDA = 2600, MAX_MOBS = 16): a parada entre ondas e o máximo de selvagens.
  paradaOndaS: 2.6,
  maxPorOnda: 16,
  pisoSPorAbate: 1.41,
});

const STATS = ['hp', 'atk', 'def', 'spAtk', 'spDef', 'speed'];
const BASE = { hp: 'baseHp', atk: 'baseAtk', def: 'baseDef', spAtk: 'baseSpAtk', spDef: 'baseSpDef', speed: 'baseSpeed' };
const tiposDe = (esp) => [esp.type1, esp.type2].filter(Boolean);
const ivSpeed = (iv) => Math.min(32, Math.max(1, Math.round(Number(iv) || 1)));

export function dano(nivel, poder, atk, def, stab, efetividade) {
  const base = ((2 * nivel / 5 + 2) * poder * Math.max(1, atk) / Math.max(1, def)) / 50 + 2;
  return base * (stab ? REGRAS.stab : 1) * efetividade * REGRAS.aleatorioMedio;
}

export function ampliar(v, fator) {
  if (v === 0 || v === 1) return v;
  return v > 1 ? 1 + (v - 1) * fator : v / fator;
}

function statsDoSelvagem(esp, nivel) {
  const s = {};
  for (const k of STATS) s[k] = ((esp[BASE[k]] ?? 0) + 2 * REGRAS.ivSelvagem) * nivel / 100;
  return s;
}

function hpsDoSelvagem(esp, nivel, multHp) {
  const n = RITMO.amostrasHp;
  const hps = [];
  for (let i = 0; i < n; i++) {
    const iv = 1 + Math.round((i + 0.5) * 31 / n);
    const hp = ((esp.baseHp ?? 0) + 2 * iv) * nivel / 100;
    hps.push(Math.max(REGRAS.hpMin, Math.round(hp * REGRAS.hpMult)) * multHp);
  }
  return hps;
}

// Tempo morto por abate num mapa de `sMapa`, quando cada luta dura `luta` segundos.
export function tempoMorto(sMapa, luta) {
  const encurta = Math.max(0, RITMO.caminhadaFracao * sMapa - RITMO.caminhadaPisoS);
  return sMapa - encurta * (1 - Math.exp(-luta / RITMO.caminhadaTauS));
}

// Segundos de luta por abate: a cada vez, o golpe pronto de maior dano; sem nenhum, a Investida;
// sem nenhum dos dois, espera o primeiro que ficar pronto. As recargas correm no tempo morto.
function lutaPorAbate(golpes, investida, intervaloS, hps, mortoS) {
  const ordem = golpes.map((_, i) => i).filter((i) => golpes[i].d > 0).sort((a, b) => golpes[b].d - golpes[a].d);
  const pronto = golpes.map(() => 0);
  let investidaPronta = 0;
  let t = 0;
  let total = 0;
  for (const hp of hps) {
    let feito = 0;
    let n = 0;
    const inicio = t;
    let ultimo = t;
    while (feito < hp) {
      if (++n > RITMO.maxGolpesPorAbate) return Infinity;
      const i = ordem.find((j) => pronto[j] <= t);
      if (i !== undefined) {
        feito += golpes[i].d; pronto[i] = t + golpes[i].recargaS; ultimo = t; t += intervaloS;
      } else if (investida.d > 0 && investidaPronta <= t) {
        feito += investida.d; investidaPronta = t + investida.recargaS; ultimo = t; t += intervaloS;
      } else {
        let prox = investida.d > 0 ? investidaPronta : Infinity;
        for (const j of ordem) prox = Math.min(prox, pronto[j]);
        if (!Number.isFinite(prox)) return Infinity;
        t = Math.max(t, prox);
      }
    }
    total += ultimo - inicio;
    t = ultimo + mortoS;
  }
  return total / hps.length;
}

// A espécie tem arte Shiny? Sem arte o jogo não dá Shiny; as formas de Orre (13000+) usam a do nacional.
export const temArteShiny = (pokeId, looks) => !looks || pokeId in looks || (pokeId >= 13000 && (pokeId % 1000) in looks);

/** Chance de UMA bola fechar no selvagem caído (hp 0), com os boosts e o teto da fórmula. */
export function chanceDeCaptura(esp, cap, mod) {
  if (cap.catchRate >= 255) return 1;
  const fator = mod.capturaDegrau.fatorDeCaptura({
    tetoCaptura: esp.tetoCaptura,
    peloDegrau: mod.capturaDegrau.capturaPeloDegrau(esp.pokeId, cap.chaves),
    preco: esp.priceNpc > 0 ? esp.priceNpc : cap.precoSemPreco,
    raridadeDiv: cap.raridadeDiv,
    porDegrau: cap.porDegrau ?? mod.capturaDegrau.FATOR_CAPTURA_DO_DEGRAU,
  });
  const p = Math.max(cap.piso, Math.min(cap.teto, cap.base * (cap.catchRate / fator) * 1.4));
  // Prey de captura multiplica só a espécie da cartela, junto com os boosts (o teto continua valendo).
  return Math.min(cap.teto, p * cap.multCaptura * multCapturaPrey(cap.prey, esp.pokeId));
}

/**
 * Monta a conta de captura: a bola (a de maior eficiência entre as marcadas no arremesso automático que
 * você tem; sem nenhuma, a melhor da bolsa) e os boosts ativos. `null` se faltar o catálogo de bolas.
 */
export function prepararCaptura({ bolas = [], constantes = {}, chanceShiny, shinyLooks = null, conta = null, hunts = [], mod, agora = Date.now(), multExtraCaptura = 1, multExtraShiny = 1, bolaUsadaId = null, prey = [] }) {
  if (!bolas.length || !mod.capturaDegrau) return null;
  const tem = (b) => (Number(conta?.balls?.[b.id]) || 0) > 0;
  const melhor = (lista) => [...lista].sort((a, b) => b.catchRate - a.catchRate)[0] ?? null;
  // A bola que o jogo arremessa: a que o hub viu sair nesta abertura; sem medição, a primeira
  // marcada no arremesso automático que ainda tem na bolsa (com Ultra e Beast marcadas, o jogo
  // gasta a Ultra primeiro e guarda a Beast).
  const usada = bolaUsadaId != null ? bolas.find((b) => Number(b.id) === Number(bolaUsadaId)) ?? null : null;
  const marcada = usada ? null : (conta?.automation?.ballIds ?? []).map((id) => bolas.find((b) => Number(b.id) === Number(id))).find((b) => b && tem(b)) ?? null;
  const bola = usada ?? marcada ?? melhor(bolas.filter(tem)) ?? melhor(bolas.filter((b) => b.compravel)) ?? bolas[0];
  const ativo = (chave) => agora < (Number(conta?.loja?.boosts?.[chave]) || 0);
  const multBoost = (chave) => (ativo(chave) ? Number((constantes.tiposBoost ?? []).find((b) => b.chave === chave)?.mult) || 2 : 1);
  return {
    bola: { id: bola.id, nome: bola.nome, origem: usada ? 'usada' : marcada ? 'marcada' : tem(bola) ? 'bolsa' : 'nenhuma' },
    catchRate: Number(bola.catchRate) || 1,
    base: 0.0075, piso: 0.003, teto: 0.1, raridadeDiv: 17, precoSemPreco: 6.5e9, ...(constantes.captura ?? {}),
    chanceShiny: Number(chanceShiny) || 1 / 24000,
    multCaptura: multBoost('captura') * multExtraCaptura,
    multShiny: multBoost('shiny') * multExtraShiny,
    shinyLooks,
    chaves: mod.capturaDegrau.chavesEmHunt(hunts),
    prey: Array.isArray(prey) ? prey : [],
  };
}

/**
 * Prepara o que não muda de hunt para hunt: golpes liberados do pokémon com a recarga do Speed.
 * `pokemon`: { speciesId, level, stats: {hp, atk, def, spAtk, spDef, speed}, ivs: { speed }, maxHp? }.
 */
export function prepararPokemon(pokemon, especies, mod) {
  const esp = especies.get(pokemon.speciesId);
  if (!esp) throw new Error(`a espécie ${pokemon.speciesId} não está no catálogo do jogo`);
  const iv = ivSpeed(pokemon.ivs?.speed);
  const golpes = (esp.attacks ?? [])
    .filter((a) => (a.learnLevel ?? 1) <= pokemon.level)
    .map((a) => ({ ...a, recargaS: mod.cooldown.cooldownGolpeComSpeed(a.cooldownMs, esp.baseSpeed, iv) / 1000 }));
  const desconto = (ms) => Math.max(REGRAS.pisoIntervaloMs, ms - iv * REGRAS.msPorIvSpeed) / 1000;
  return {
    ...pokemon,
    esp,
    tipos: pokemon.tipos?.length ? pokemon.tipos : tiposDe(esp),
    golpes,
    intervaloS: desconto(REGRAS.intervaloMs),
    investidaRecargaS: desconto(REGRAS.investidaRecargaMs),
    hpCombate: pokemon.maxHp ?? Math.max(REGRAS.hpMin, Math.round(pokemon.stats.hp * REGRAS.hpMult)),
  };
}

function criarEfetividade(consts, mod) {
  const cache = new Map();
  const fator = consts.ampliacaoHunt ?? 1.5;
  return (atq, d1, d2) => {
    const k = `${atq}|${d1}|${d2 ?? ''}`;
    if (!cache.has(k)) cache.set(k, ampliar(mod.tipos.efetividade(atq, d1, d2 ?? null, consts.tabelaTipos), fator));
    return cache.get(k);
  };
}

// O multiplicador de tipo "de verdade" (sem a ampliação da hunt) do melhor golpe contra o selvagem principal,
// como o Hunt Analyser do jogo mostra: ×0,25 quando os dois tipos do selvagem resistem ao golpe.
function multDoGolpe(tipo, alvos, consts, mod) {
  const principal = alvos.slice().sort((a, b) => b.pontos - a.pontos)[0]?.esp;
  if (!principal) return null;
  const t = tiposDe(principal);
  const v = mod.tipos.efetividade(tipo, t[0], t[1] ?? null, consts.tabelaTipos);
  return Number.isFinite(v) ? v : null;
}

// Rótulo igual ao do jogo: ×0, ×0,25, ×0,5, ×1, ×2, ×4.
export function rotuloMultTipo(mult) {
  if (mult == null || !Number.isFinite(mult)) return '';
  if (mult === 0) return '×0';
  if (mult <= 0.25) return '×0,25';
  if (mult <= 0.5) return '×0,5';
  if (mult >= 4) return '×4';
  if (mult >= 2) return '×2';
  return '×1';
}

const tipoDaInvestida = (tipos, ef, alvo) => (tipos[1] && ef(tipos[0], alvo[0], alvo[1]) === 0 ? tipos[1] : tipos[0]);

/** Simula uma hunt. Devolve a linha do ranking (ou `inviavel` quando o pokémon não consegue matar). */
export function simularHunt(h, pk, ctx) {
  const { especies, consts, mod, ef } = ctx;
  const alvos = (h.especies ?? []).map((e) => ({ esp: especies.get(e.pokeId), pontos: Number(e.pontos) || 0 })).filter((e) => e.esp && e.pontos > 0);
  const semPrey = alvos.reduce((s, e) => s + e.pontos, 0);
  if (!semPrey) return null;
  // Prey de Spawn: +N selvagens da espécie da cartela em cada onda. Os pontos da hunt são os selvagens de cada
  // onda (como o Hunt Analyser do jogo conta, até 16): a espécie da cartela pesa mais na mistura, e a parada
  // entre uma onda e outra se divide por mais selvagens.
  let extrasSpawn = 0;
  for (const a of alvos) {
    const n = extrasDeSpawnPrey(ctx.prey, a.esp.pokeId);
    if (n > 0) { a.pontos += n; extrasSpawn += n; }
  }
  const total = semPrey + extrasSpawn;
  const nivel = h.nivel ?? 1;
  const doMapa = ctx.tabelaDeMapas?.mapas?.[ctx.tabelaDeMapas?.hunts?.[h.slug]]?.s;
  let sMapa = ctx.ritmoMedido?.[h.slug] ?? doMapa ?? ctx.tabelaDeMapas?.faixa?.mediana ?? RITMO.sPorAbateTipico;
  const origemRitmo = ctx.ritmoMedido?.[h.slug] ? 'medido' : doMapa ? 'mapa' : 'tipico';
  // O ritmo medido já tem o Spawn dentro (foi medido com a cartela valendo); os outros ganham a parada repartida.
  if (extrasSpawn > 0 && origemRitmo !== 'medido') {
    const onda = Math.min(RITMO.maxPorOnda, semPrey);
    sMapa = Math.max(RITMO.pisoSPorAbate, sMapa - RITMO.paradaOndaS / onda + RITMO.paradaOndaS / (onda + extrasSpawn));
  }
  const multHp = consts.multHpSelvagem ?? 5;
  const multDano = consts.multDanoSelvagem ?? 1.8;

  const lutas = [];
  let xpAbate = 0; let ouroAbate = 0; let pior = 0; let melhorGolpe = null; let melhorPeso = -1; let efetividade = 0;
  let captura = 0; let shiny = 0;
  const cap = ctx.captura;
  const saz = ctx.sazonal;
  const multSazonal = (atacante, defensor) => (saz?.tipo && saz.mult ? saz.mult(saz.tipo, atacante, defensor) : 1);
  const tiposNoDia = (tipos) => (saz?.escudo ? [] : tipos); // com o Shield, o selvagem não conta como do tipo
  for (const { esp, pontos } of alvos) {
    const w = pontos / total;
    const alvo = tiposDe(esp);
    const st = statsDoSelvagem(esp, nivel);
    // Prey: dano a mais nesta espécie e dano a menos dela em você (só a espécie da cartela).
    const multEu = multSazonal(pk.tipos, tiposNoDia(alvo)) * multDanoPrey(ctx.prey, esp.pokeId);
    const golpes = pk.golpes.map((g) => {
      const fisico = g.category !== 'SPECIAL';
      const e = ef(g.type, alvo[0], alvo[1]);
      return { g, e, recargaS: g.recargaS, d: dano(pk.level, Math.max(REGRAS.poderMinimo, g.power), fisico ? pk.stats.atk : pk.stats.spAtk, fisico ? st.def : st.spDef, pk.tipos.includes(g.type), e) * multEu };
    });
    for (const x of golpes) if (x.d * w > melhorPeso) { melhorPeso = x.d * w; melhorGolpe = x; }
    const ti = tipoDaInvestida(pk.tipos, ef, alvo);
    const investida = { d: dano(pk.level, REGRAS.investidaPoder, pk.stats.atk, st.def, true, ef(ti, alvo[0], alvo[1])) * multEu, recargaS: pk.investidaRecargaS };
    const multEle = multSazonal(tiposNoDia(alvo), pk.tipos) * multDefesaPrey(ctx.prey, esp.pokeId);
    lutas.push({ w, golpes, investida, hps: hpsDoSelvagem(esp, nivel, multHp) });

    // O pior golpe que este selvagem pode dar (rolagem máxima): com poção automática, só morre quem leva o HP inteiro de uma vez.
    const meus = pk.tipos;
    const golpesDele = (esp.attacks ?? []).filter((a) => (a.learnLevel ?? 1) <= nivel);
    for (const a of golpesDele) {
      const fisico = a.category !== 'SPECIAL';
      const d = dano(nivel, Math.max(REGRAS.poderMinimo, a.power), fisico ? st.atk : st.spAtk, fisico ? pk.stats.def : pk.stats.spDef, alvo.includes(a.type), ef(a.type, meus[0], meus[1]));
      pior = Math.max(pior, d / REGRAS.aleatorioMedio * multDano * multEle);
    }
    const tiDele = tipoDaInvestida(alvo, ef, meus);
    pior = Math.max(pior, dano(nivel, REGRAS.investidaPoder, st.atk, pk.stats.def, true, ef(tiDele, meus[0], meus[1])) / REGRAS.aleatorioMedio * multDano * multEle);

    xpAbate += w * mod.recompensa.xpPorDerrota(h, nivel, esp);
    ouroAbate += w * mod.recompensa.ouroPorDerrotaHunt(h, nivel, esp);
    if (cap) {
      const p = chanceDeCaptura(esp, cap, mod);
      captura += w * p;
      if (temArteShiny(esp.pokeId, cap.shinyLooks)) shiny += w * p * cap.chanceShiny * cap.multShiny;
    }
  }
  if (melhorGolpe) for (const l of lutas) efetividade += l.w * l.golpes.find((x) => x.g === melhorGolpe.g).e;

  const lutaCom = (morto) => lutas.reduce((s, l) => s + l.w * lutaPorAbate(l.golpes, l.investida, pk.intervaloS, l.hps, morto), 0);
  // Luta e caminhada se acertam: mais luta, menos caminhada; menos caminhada, menos recarga para a luta.
  let morto = sMapa;
  let luta = lutaCom(morto);
  for (let i = 0; i < 8 && Number.isFinite(luta) && luta > 0.02; i++) {
    const novo = (morto + tempoMorto(sMapa, luta)) / 2;
    if (Math.abs(novo - morto) < 0.005) break;
    morto = novo;
    luta = lutaCom(morto);
  }
  const base = {
    slug: h.slug, nome: h.nome, regiao: h.regiao ?? null, nivel,
    especie: alvos.slice().sort((a, b) => b.pontos - a.pontos)[0]?.esp?.name ?? h.nome,
    pokeId: Number(alvos.slice().sort((a, b) => b.pontos - a.pontos)[0]?.esp?.pokeId) || null, // ícone da hunt
    golpe: melhorGolpe ? { nome: melhorGolpe.g.name, tipo: melhorGolpe.g.type } : null,
    efetividade,
    multTipo: melhorGolpe ? multDoGolpe(melhorGolpe.g.type, alvos, consts, mod) : null,
    // Prey que vale nesta hunt (espécies dela com cartela): para a tela marcar
    prey: (ctx.prey ?? []).filter((e) => alvos.some((a) => idAtual(a.esp.pokeId) === e.pk)).map((e) => ({ pokeId: e.pk, nome: alvos.find((a) => idAtual(a.esp.pokeId) === e.pk)?.esp?.name ?? null, bonus: e.bonus, valor: e.valor })),
  };
  if (!Number.isFinite(luta)) return { ...base, inviavel: true, abatesH: 0, xpH: 0, ouroH: 0, lutaS: null, mortesH: 0, umHit: false, capturasH: 0, shinyH: 0 };

  const porAbate = morto + luta;
  let abatesH = 3600 / porAbate;
  const umHit = pior >= pk.hpCombate;
  let mortesH = 0;
  if (umHit) {
    // Cada vida dura em média os abates até o primeiro golpe que mata de uma vez.
    const abatesPorVida = Math.max(0.05, pk.hpCombate / pior);
    const vidaS = abatesPorVida * porAbate;
    const morteS = RITMO.respawnS + RITMO.corridaVoltaS;
    mortesH = 3600 / (vidaS + morteS);
    abatesH *= vidaS / (vidaS + morteS);
  }
  // Ao2 do inicial (150 mil abates): cada golpe acerta o alvo e mais 1 selvagem colado nele, menos na Outland.
  // Conta o teto (sempre há um selvagem colado); o ajuste pelo ritmo medido corrige para o que a hunt dá de fato.
  const ao2 = !!ctx.ao2 && !ctx.ao2.foraDe?.has(h.slug);
  if (ao2) abatesH *= ctx.ao2.alvos ?? 2;
  return {
    ...base, inviavel: false, ao2,
    lutaS: luta, porAbateS: porAbate, abatesH, mortesH, umHit, riscoPct: pior / pk.hpCombate,
    xpAbate, ouroAbate, xpH: abatesH * xpAbate, ouroH: abatesH * ouroAbate,
    ritmo: origemRitmo, sMapa,
    capturaChance: cap ? captura : null, capturasH: abatesH * captura, shinyH: abatesH * shiny,
    horasPorShiny: shiny > 0 ? 1 / (abatesH * shiny) : null,
  };
}

/**
 * Ranking de todas as hunts para o pokémon. `nivelTreinador` separa as liberadas.
 * `aoPasso(feitas, total)` deixa quem chama ceder a vez (a simulação inteira leva alguns segundos).
 */
export async function ranquear({ pokemon, especies, hunts, consts, mod, nivelTreinador = Infinity, ritmoMedido = null, tabelaDeMapas = null, captura = null, sazonal = null, prey = [], ao2 = null, aoPasso = null }) {
  const pk = prepararPokemon(pokemon, especies, mod);
  const ctx = { especies, consts, mod, ef: criarEfetividade(consts, mod), ritmoMedido, tabelaDeMapas, captura, sazonal, prey: Array.isArray(prey) ? prey : [], ao2 };
  const linhas = [];
  for (let i = 0; i < hunts.length; i++) {
    const l = simularHunt(hunts[i], pk, ctx);
    if (l) linhas.push({ ...l, liberada: (hunts[i].nivel ?? 1) <= nivelTreinador });
    if (aoPasso && i % 60 === 59) await aoPasso(i + 1, hunts.length);
  }
  return { pokemon: { nome: pk.esp.name, nivel: pk.level, tipos: pk.tipos, golpes: pk.golpes.map((g) => g.name) }, linhas };
}

/**
 * Chance de captura e de Shiny por arremesso na hunt, espécie por espécie, com e sem os boosts.
 * O Shiny é sorteado a cada arremesso, antes de saber se a bola fecha (Pokepédia do jogo); capturar um
 * Shiny = chance de Shiny × chance de captura. `cap`: o que `prepararCaptura` devolve.
 */
export function chancesDaHunt({ h, especies, cap, mod }) {
  const alvos = (h?.especies ?? []).map((e) => ({ esp: especies.get(e.pokeId), pontos: Number(e.pontos) || 0 })).filter((e) => e.esp && e.pontos > 0);
  const total = alvos.reduce((s, e) => s + e.pontos, 0);
  if (!total || !cap) return null;
  const semBoost = { ...cap, multCaptura: 1, prey: [] };
  const linhas = alvos.map(({ esp, pontos }) => {
    const w = pontos / total;
    const captura = chanceDeCaptura(esp, cap, mod);
    const capturaSemBoost = chanceDeCaptura(esp, semBoost, mod);
    const temShiny = temArteShiny(esp.pokeId, cap.shinyLooks);
    const shiny = temShiny ? cap.chanceShiny * cap.multShiny : 0;
    return { pokeId: esp.pokeId, nome: esp.name, peso: w, captura, capturaSemBoost, preyCaptura: multCapturaPrey(cap.prey, esp.pokeId), noTeto: captura >= cap.teto - 1e-12, temShiny, shiny, shinySemBoost: temShiny ? cap.chanceShiny : 0, shinyCapturado: shiny * captura };
  }).sort((a, b) => b.peso - a.peso);
  const media = (campo) => linhas.reduce((s, l) => s + l.peso * l[campo], 0);
  return {
    linhas,
    captura: media('captura'), capturaSemBoost: media('capturaSemBoost'),
    shiny: media('shiny'), shinySemBoost: media('shinySemBoost'), shinyCapturado: media('shinyCapturado'),
    teto: cap.teto,
  };
}
