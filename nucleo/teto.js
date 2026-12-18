// Limite de pokémon por conta (novidade do jogo de 17/12/2026): 5.000 no Depot e 5.000 na Coleção. Com o Depot
// cheio a captura para (a hunt segue dando XP e ouro); com a Coleção cheia a compra de pokémon no Mercado é recusada.
// A conta é a mesma da tela oficial: fora da equipe, travado = Coleção, o resto = Depot, mais os anunciados e os lances
// do Leilão que o servidor manda em estado.teto. Só leitura. Sem Electron e sem rede, para dar para testar.

export const TETO_PERTO_PCT = 95; // o mesmo "perto" do jogo

const n = (v) => Math.max(0, Math.floor(Number(v)) || 0);

/** 'cheio', 'perto' ou null. */
export function nivelDoTeto(qtd, max) {
  const v = Number(qtd);
  const m = Number(max);
  if (!Number.isFinite(v) || !Number.isFinite(m) || m <= 0) return null;
  if (v >= m) return 'cheio';
  return v * 100 >= m * TETO_PERTO_PCT ? 'perto' : null;
}

/**
 * Contagem do Depot e da Coleção da conta, ou null se o jogo ainda não mandou o teto.
 * → { depot, colecao, maxDepot, maxColecao, nivelDepot, nivelColecao }
 */
export function tetoDaConta(c) {
  const x = c?.teto;
  if (!x || !(Number(x.maxDepot) > 0) || !(Number(x.maxColecao) > 0) || !Array.isArray(c.pokemons)) return null;
  const travados = new Set((c.automation?.pokemonTravado ?? []).map(Number));
  let depot = 0;
  let colecao = 0;
  for (const p of c.pokemons) {
    if (!p || p.slot != null) continue;
    if (travados.has(Number(p.id))) colecao++;
    else depot++;
  }
  depot += n(x.anunciadosDepot);
  colecao += n(x.anunciadosColecao) + n(x.leilaoColecao);
  const maxDepot = n(x.maxDepot);
  const maxColecao = n(x.maxColecao);
  return { depot, colecao, maxDepot, maxColecao, nivelDepot: nivelDoTeto(depot, maxDepot), nivelColecao: nivelDoTeto(colecao, maxColecao) };
}

/** Texto curto para o cartão: "Depot 4.812/5.000". */
export const textoDoTeto = (t, lado = 'depot') => (t ? `${lado === 'colecao' ? 'Coleção' : 'Depot'} ${t[lado].toLocaleString('pt-BR')}/${t[lado === 'colecao' ? 'maxColecao' : 'maxDepot'].toLocaleString('pt-BR')}` : '');

/**
 * Condições para o Vigia: Depot perto/cheio (a captura para) e Coleção cheia (compra de pokémon recusada).
 *  contas: [{ nick, teto }]
 */
export function condicoesDoTeto(contas = []) {
  const c = [];
  for (const conta of contas) {
    const t = conta?.teto;
    if (!t) continue;
    c.push({
      chave: `teto-depot:${conta.nick}`, tipo: 'teto', ativo: !!t.nivelDepot, esperarMs: 0,
      titulo: t.nivelDepot === 'cheio' ? `${conta.nick}: Depot cheio, a captura parou` : `${conta.nick}: Depot quase cheio`,
      texto: `${textoDoTeto(t)}. Com o Depot cheio a conta segue caçando, mas não captura. Venda, oferende ou guarde pokémon na Coleção.`,
      alvo: conta.nick,
    });
    c.push({
      chave: `teto-colecao:${conta.nick}`, tipo: 'teto', ativo: t.nivelColecao === 'cheio', esperarMs: 0,
      titulo: `${conta.nick}: Coleção cheia`,
      texto: `${textoDoTeto(t, 'colecao')}. Nada novo entra na Coleção: o jogo recusa a compra de pokémon no Mercado e o lance no Leilão.`,
      alvo: conta.nick,
    });
  }
  return c;
}
