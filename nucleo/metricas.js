// Contagem por conta a partir das mensagens do servidor.
// Mesmos critérios do painel "Sessão" da tela do jogo: abate só conta selvagem,
// shiny visto conta no arremesso, gasto de bola/poção/revive por item.

const n = (v) => Number(v) || 0;

// Itens raros acompanhados por id (ids do cliente 1.488.1).
export const DROPS_ACOMPANHADOS = {
  70000: 'bossTokens',
  70011: 'fragChave',
  70012: 'fragShiny',
  70013: 'fragBicicleta',
  70014: 'fragMega',
  70015: 'fragMegaShiny',
};

export function metricasNovas(agora = Date.now()) {
  return {
    inicio: agora,
    msOnline: 0, // tempo online acumulado (a sessão soma quando sai de online)
    onlineDesde: null,
    abates: 0,
    xpTreinador: 0,
    xpPokemon: 0,
    ouro: 0,
    capturas: 0,
    shiniesVistos: 0,
    shinies: 0,
    desmaios: 0,
    raros: Object.fromEntries(Object.values(DROPS_ACOMPANHADOS).map((c) => [c, 0])),
    bolas: {},
    pocoes: {},
    revives: {},
    drops: {}, // itemId -> quantidade (loot dos abates)
  };
}

// Gasto dos últimos 60 min, por minuto e por item ({ minuto: { b|p|r: { id: n } } }): a duração do estoque
// usa o gasto de agora; a média da sessão mistura item que já acabou (trocou de poção, de bola).
export const JANELA_MIN = 60;
function anotarJanela(m, campo, id, agora) {
  const chave = Number(id);
  if (!Number.isInteger(chave) || chave <= 0) return;
  const min = Math.floor(agora / 60_000);
  const j = (m.janela ??= {});
  const b = (j[min] ??= {});
  const mapa = (b[campo] ??= {});
  mapa[chave] = (mapa[chave] || 0) + 1;
  for (const k of Object.keys(j)) if (Number(k) < min - JANELA_MIN) delete j[k];
}

/**
 * Gasto por hora de cada item na janela: cada item conta desde o primeiro minuto em que apareceu nela (no
 * mínimo 5 min), para um item que acabou de entrar no lugar de outro não sair com ritmo baixo demais.
 * `campo`: 'b' bolas, 'p' poções, 'r' revives. Devolve { porId: { id: por hora }, total: por hora, desdeMin }
 * ou null quando a métrica não tem janela (conta aberta antes desta versão).
 */
export function gastoNaJanela(m, campo, agora = Date.now(), horasOnline = Infinity) {
  if (!m?.janela) return null;
  const agoraMin = Math.floor(agora / 60_000);
  const limite = Math.max(5, Math.min(JANELA_MIN, (Number(horasOnline) || 0) * 60));
  const qtd = {};
  const primeiro = {};
  let primeiroGeral = null;
  for (const [k, b] of Object.entries(m.janela)) {
    const min = Number(k);
    if (min < agoraMin - JANELA_MIN || !b?.[campo]) continue;
    for (const [id, n] of Object.entries(b[campo])) {
      qtd[id] = (qtd[id] || 0) + Number(n);
      primeiro[id] = Math.min(primeiro[id] ?? Infinity, min);
    }
    primeiroGeral = Math.min(primeiroGeral ?? Infinity, min);
  }
  const horasDe = (desde) => Math.min(limite, Math.max(5, agoraMin - desde + 1)) / 60;
  const porId = Object.fromEntries(Object.entries(qtd).map(([id, n]) => [id, n / horasDe(primeiro[id])]));
  const somaQtd = Object.values(qtd).reduce((s, n) => s + n, 0);
  return { porId, total: primeiroGeral == null ? 0 : somaQtd / horasDe(primeiroGeral), desdeMin: primeiroGeral };
}

function somar(mapa, id, qtd = 1) {
  const chave = Number(id);
  const q = Number(qtd);
  if (!Number.isInteger(chave) || chave <= 0 || !Number.isInteger(q) || q < 1) return;
  mapa[chave] = (mapa[chave] || 0) + q;
}

// Loot dos abates: o jogo manda o drop com itemId ou só com o nome (aí a chave é "n:<nome>", resolvida depois pelo catálogo).
function somarDrops(m, drops) {
  for (const d of Array.isArray(drops) ? drops : []) {
    const id = Number(d?.itemId);
    const chave = Number.isInteger(id) && id > 0 ? String(id) : typeof d?.nome === 'string' && d.nome ? `n:${d.nome.slice(0, 60)}` : null;
    const q = Math.floor(n(d?.qtd)) || 1;
    if (!chave || q < 1 || q > 100_000) continue;
    const mapa = (m.drops ??= {});
    if (!(chave in mapa) && Object.keys(mapa).length >= 300) continue;
    mapa[chave] = (mapa[chave] || 0) + q;
  }
}

// Aplica um evento de batalha ({ k: ... }). Devolve true se mudou algo.
export function contarEvento(m, e, agora = Date.now()) {
  if (!m || !e) return false;
  switch (e.k) {
    case 'morte':
      if (e.quem !== 'selvagem') {
        m.desmaios++;
        return true;
      }
      m.abates++;
      m.xpTreinador += n(e.xpTreinador ?? e.xp);
      m.xpPokemon += n(e.xpPokemon ?? e.xp);
      m.ouro += n(e.ouro);
      for (const d of Array.isArray(e.drops) ? e.drops : []) {
        const campo = DROPS_ACOMPANHADOS[Number(d?.itemId)];
        if (campo) m.raros[campo] += n(d.qtd) || 1;
      }
      somarDrops(m, e.drops);
      return true;
    case 'bossMorto':
      m.xpTreinador += n(e.xpTreinador ?? e.xp);
      m.xpPokemon += n(e.xpPokemon ?? e.xp);
      m.ouro += n(e.valor);
      somarDrops(m, e.drops);
      return true;
    case 'bola':
      if (e.shiny) m.shiniesVistos++;
      somar(m.bolas, e.ballId);
      anotarJanela(m, 'b', e.ballId, agora);
      return true;
    case 'capturado':
      m.capturas++;
      if (e.pokemon?.shiny) m.shinies++;
      return true;
    case 'cura':
      somar(m.pocoes, e.itemId);
      anotarJanela(m, 'p', e.itemId, agora);
      return true;
    case 'revive':
      somar(m.revives, e.itemId);
      anotarJanela(m, 'r', e.itemId, agora);
      return true;
    default:
      return false;
  }
}

// Ritmo por hora (só a partir de 2 minutos, para não mostrar número inflado no começo).
export function ritmo(m, agora = Date.now(), msOnline = null) {
  // Por hora ONLINE: o tempo pausado (tela do jogo aberta, queda, conta aberta em outro lugar) não entra.
  const ms = msOnline ?? (m.msOnline != null ? m.msOnline + (m.onlineDesde ? agora - m.onlineDesde : 0) : agora - m.inicio);
  const horas = ms / 3_600_000;
  if (horas < 2 / 60) return null;
  const porHora = (v) => Math.round(v / horas);
  return {
    horas: Number(horas.toFixed(2)),
    abatesH: porHora(m.abates),
    xpTreinadorH: porHora(m.xpTreinador),
    xpPokemonH: porHora(m.xpPokemon),
    ouroH: porHora(m.ouro),
    capturasH: porHora(m.capturas),
    desmaiosH: porHora(m.desmaios),
  };
}

// Junta o estado parcial que o servidor manda (delta: 1) no estado completo da conta.
export function criarMescla() {
  let campos = null;
  let pokemons = new Map();
  return function mesclar(parcial) {
    if (!parcial) return campos ? montar() : null;
    const { cheio, pokemons: lista, pkMud, pkFora, dexMud, dexFora, ...resto } = parcial;
    if (cheio || !campos) {
      campos = { ...resto };
      pokemons = new Map((lista ?? []).map((p) => [p.id, p]));
      return montar();
    }
    Object.assign(campos, resto);
    if (lista) pokemons = new Map(lista.map((p) => [p.id, p]));
    for (const p of pkMud ?? []) pokemons.set(p.id, p);
    for (const id of pkFora ?? []) pokemons.delete(id);
    if (dexMud || dexFora) {
      campos.pokedex = { ...(campos.pokedex ?? {}), ...(dexMud ?? {}) };
      for (const k of dexFora ?? []) delete campos.pokedex[k];
    }
    return montar();
  };
  function montar() {
    return { ...campos, pokemons: [...pokemons.values()] };
  }
}
