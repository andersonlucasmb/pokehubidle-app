// Habilidades do Inicial (update de 06/12/2026): o inicial ganha habilidades pelos abates que faz como pokémon
// ativo. Com 150 mil, o Ao2 (cada golpe acerta o alvo e mais 1 selvagem colado nele, menos na Outland); com
// 300 mil, o TM do tipo dele (Z-Move com metade do dano). A contagem começou do zero em 06/12.
//
// As contas vêm do módulo do próprio jogo (shared/habilidades-inicial.mjs), carregado na hora pelo
// jogo-online: o hub não guarda cópia. Sem o módulo, usa os números das novidades do jogo (150 mil e 300 mil).

const PADRAO = { aoe: 150_000, zmove: 300_000 };
const NOMES = { aoe: 'Ao2', zmove: 'TM' };

const contagem = (v) => {
  const n = Math.floor(Number(v));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

/** Os marcos [{ chave, nome, abates }], do módulo do jogo ou o padrão. */
export function marcosDoInicial(mod = null) {
  const lista = Array.isArray(mod?.MARCOS_INICIAL) && mod.MARCOS_INICIAL.length
    ? mod.MARCOS_INICIAL.map((m) => ({ chave: m.chave, abates: Number(m.abates) }))
    : Object.entries(PADRAO).map(([chave, abates]) => ({ chave, abates }));
  return lista.filter((m) => m.abates > 0).map((m) => ({ ...m, nome: NOMES[m.chave] ?? m.chave }));
}

/** O inicial da conta (o pokémon com `starter`), ou null. */
export function acharInicial(conta) {
  return (Array.isArray(conta?.pokemons) ? conta.pokemons : []).find((p) => p?.starter) ?? null;
}

/** O pokémon tem o Ao2 do inicial? */
export function temAo2(pk, mod = null) {
  if (!pk?.starter) return false;
  if (typeof mod?.temAoeDoInicial === 'function') return !!mod.temAoeDoInicial(pk);
  const aoe = marcosDoInicial(mod).find((m) => m.chave === 'aoe');
  return contagem(pk.abatesInicial) >= (aoe?.abates ?? PADRAO.aoe);
}

/**
 * Situação do inicial da conta: abates, marcos (com quanto falta e a fração da trilha) e, se ele é o ativo,
 * em quanto tempo chega no próximo marco pelo ritmo de abates medido.
 * `abatesH`: abates por hora da conta nesta abertura (só conta para o inicial quando ele é o ativo).
 */
export function situacaoDoInicial(conta, mod = null, abatesH = null) {
  const pk = acharInicial(conta);
  if (!pk) return null;
  const n = contagem(pk.abatesInicial);
  const marcos = marcosDoInicial(mod).map((m) => ({ ...m, ok: n >= m.abates, falta: Math.max(0, m.abates - n) }));
  const proximo = marcos.find((m) => !m.ok) ?? null;
  const ultimo = marcos[marcos.length - 1]?.abates ?? 1;
  const ativo = pk.id != null && pk.id === conta?.activeId;
  const horas = proximo && ativo && abatesH > 0 ? proximo.falta / abatesH : null;
  return {
    id: pk.id ?? null,
    nome: pk.nome ?? null,
    looktypes: [pk.shiny ? pk.lookShiny : null, pk.looktype].map(Number).filter((x) => x > 1),
    abates: n,
    temCampo: Object.hasOwn(pk, 'abatesInicial'),
    ativo,
    marcos,
    proximo,
    fracao: Math.min(1, n / ultimo),
    liberados: marcos.filter((m) => m.ok).length,
    horas,
  };
}

/**
 * Avisos de marco: um por conta e por marco, quando o inicial chega lá. Só para contas com o campo de abates
 * (sem ele, não há o que conferir). `contas`: [{ nick, inicial: situacaoDoInicial(...) }].
 */
export function condicoesDoInicial(contas = []) {
  const c = [];
  for (const { nick, inicial } of contas) {
    if (!inicial?.temCampo) continue;
    for (const m of inicial.marcos) {
      c.push({
        chave: `inicial:${nick}:${m.chave}`,
        tipo: 'inicial',
        ativo: m.ok,
        esperarMs: 0,
        rearmar: false,
        titulo: `${nick}: o inicial liberou o ${m.nome}`,
        texto: m.chave === 'aoe'
          ? `${inicial.nome ?? 'O inicial'} chegou a ${m.abates.toLocaleString('pt-BR')} abates: cada golpe agora acerta o alvo e mais 1 selvagem colado nele (menos na Outland).`
          : `${inicial.nome ?? 'O inicial'} chegou a ${m.abates.toLocaleString('pt-BR')} abates: ganhou o golpe TM do tipo principal dele (Z-Move com metade do dano), que vale em toda luta.`,
        alvo: nick,
      });
    }
  }
  return c;
}
