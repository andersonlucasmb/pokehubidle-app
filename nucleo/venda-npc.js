// Venda automática ao NPC: pokémon parados no Depot (a lista do Market → Vender do jogo) são vendidos ao NPC,
// um por vez, com o mesmo pedido do botão "Vender" do card ({ t: 'shop.sellPokemon', pokemonId }).
// Desligada por padrão. Nunca usa o "Vender todo o Depot" e nunca vende:
//  - quem está na equipe, o ativo, o inicial, quem está na Coleção ou segura item (XP Share etc.);
//  - os "especiais" que o próprio jogo pede confirmação para vender (shared/venda-especiais.mjs):
//    shiny, lendário/mítico, Mega, nível acima de 100, P5, TM elemental ou em área e refino;
//  - nota (N= da Calculadora) igual ou acima do limite escolhido (padrão 3,5: abaixo disso o pokémon
//    nem pode ser anunciado no Mercado da Comunidade).

export const NOTA_LIMITE_PADRAO = 3.5;
const NIVEL_ESPECIAL = 100;

/** Motivos de "especial" (o jogo pede confirmação para vender). Usa o módulo do jogo quando há. */
export function motivosEspecial(pk, mod = null) {
  const especiais = mod?.vendaEspeciais ?? mod?.especiais;
  if (typeof especiais?.motivosEspecial === 'function') {
    try { return especiais.motivosEspecial(pk).map((m) => m.motivo); } catch { /* cai na conta local */ }
  }
  const m = [];
  const id = Number(pk?.speciesId);
  if (pk?.shiny) m.push('shiny');
  if (mod?.mistico?.ehLendarioOuMitico?.(id)) m.push('lendario');
  if ((id >= 3000 && id < 4000) || (id >= 9000 && id < 10000)) m.push('mega');
  if (Number(pk?.level) > NIVEL_ESPECIAL) m.push('nivel');
  if (Number(pk?.potencia) === 5) m.push('p5');
  if (pk?.tmElemental ?? pk?.tm_elemental) m.push('zmove');
  const aoe = pk?.tmAoe ?? pk?.tm_aoe;
  if (aoe === true || aoe === 'true' || aoe === 1) m.push('aoe');
  if (Number(pk?.refinoTotal) > 0 || (pk?.refino && Object.values(pk.refino).some((v) => Number(v) > 0))) m.push('refino');
  return m;
}

/**
 * Quem pode ser vendido agora: Depot, fora da Coleção, sem especial, nota abaixo do limite.
 * `nota(pk)` devolve a nota N= (ou null quando não dá para calcular: aí não vende).
 */
export function paraVender(conta, { nota, notaLimite = NOTA_LIMITE_PADRAO, mod = null } = {}) {
  const colecao = new Set((conta?.automation?.pokemonTravado ?? []).map(Number));
  const ativo = Number(conta?.activeId);
  const lista = [];
  for (const pk of Array.isArray(conta?.pokemons) ? conta.pokemons : []) {
    const id = Number(pk?.id);
    if (!Number.isInteger(id) || id <= 0) continue;
    if (pk.slot != null || id === ativo || pk.starter || colecao.has(id) || pk.heldItemId) continue;
    if (motivosEspecial(pk, mod).length) continue;
    const n = nota ? nota(pk) : null;
    if (n == null || !(n < notaLimite)) continue;
    lista.push({ pk, nota: n });
  }
  return lista;
}

/**
 * Por conta: um pedido por vez, espera o pokémon sumir do Depot antes do próximo, no máximo `maxPorHora`, e para
 * por 30 min se o jogo recusar 3 vezes seguidas.
 */
export class VendaNpcAuto {
  constructor({ intervaloMs = 3_000, esperaMs = 15_000, maxPorHora = 120, pausaMs = 30 * 60_000 } = {}) {
    Object.assign(this, { intervaloMs, esperaMs, maxPorHora, pausaMs });
    this.contas = new Map();
  }

  estado(nick) {
    if (!this.contas.has(nick)) this.contas.set(nick, { pendente: null, ultimoEm: 0, enviados: [], falhas: 0, pausaAte: 0, vendidos: 0 });
    return this.contas.get(nick);
  }

  passo(nick, conta, { ligado = false, podeAgir = true, nota, notaLimite = NOTA_LIMITE_PADRAO, mod = null, agora = Date.now() } = {}) {
    if (!ligado || !podeAgir || !conta) return null;
    const st = this.estado(nick);
    const ids = new Set((conta.pokemons ?? []).map((p) => Number(p.id)));
    if (st.pendente) {
      if (!ids.has(st.pendente.id)) { st.pendente = null; st.falhas = 0; st.vendidos += 1; } // vendeu
      else if (agora - st.pendente.em < this.esperaMs) return null;
      else {
        st.pendente = null;
        if (++st.falhas >= 3) { st.pausaAte = agora + this.pausaMs; st.falhas = 0; return { parou: 'o jogo recusou a venda 3 vezes seguidas; tento de novo em 30 min' }; }
      }
    }
    if (agora < st.pausaAte || agora - st.ultimoEm < this.intervaloMs) return null;
    st.enviados = st.enviados.filter((t) => agora - t < 3_600_000);
    if (st.enviados.length >= this.maxPorHora) return null;
    const alvo = paraVender(conta, { nota, notaLimite, mod })[0];
    if (!alvo) return null;
    const { pk } = alvo;
    st.pendente = { id: Number(pk.id), em: agora };
    st.ultimoEm = agora;
    st.enviados.push(agora);
    const nome = pk.nome ?? pk.name ?? `#${pk.speciesId}`;
    return {
      enviar: { t: 'shop.sellPokemon', pokemonId: Number(pk.id) },
      log: `vender ao NPC: ${nome} nv ${pk.level ?? '?'} P${pk.potencia ?? '?'} (nota ${alvo.nota.toLocaleString('pt-BR', { maximumFractionDigits: 2 })})`,
    };
  }
}
