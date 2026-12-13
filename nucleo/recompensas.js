// Quando dá para resgatar cada bônus do PokeIdle nas lives. O próprio jogo diz o que cada plataforma oferece
// (estado.twitch.recompensas / estado.kick.recompensas: { tipo: 'xp' | 'captura' | 'shiny', custo }) e quanto
// tempo dura cada resgate (minutos). O hub junta isso com o saldo e o ritmo de cada live.

// Ritmo esperado para quem não é inscrito (Wiki do jogo, capítulo "Bônus de live"):
//   Twitch: +10 a cada 5 min assistindo (120/h) e um baú de +50 a cada ~15 min (200/h) = 320 por hora;
//   Kick: +10 a cada 5 min assistindo logado = 120 por hora (inscrito ganha o dobro).
export const RITMO_TWITCH_ASSISTIR = 120;
export const RITMO_TWITCH_BAUS = 200;
export const RITMO_TWITCH_TEORICO = RITMO_TWITCH_ASSISTIR + RITMO_TWITCH_BAUS;
export const RITMO_KICK_TEORICO = 120;

// Live abaixo do ritmo: menos de 85% do esperado, medido em pelo menos 50 min seguidos.
export const LIMIAR_RITMO_BAIXO = 0.85;
export const MIN_HORAS_RITMO = 50 / 60;

/** Pontos por hora esperados na plataforma. Sem o baú automático, a Twitch conta só o assistir. */
export function ritmoEsperado(plataforma, { comBau = true } = {}) {
  if (plataforma === 'twitch') return RITMO_TWITCH_ASSISTIR + (comBau ? RITMO_TWITCH_BAUS : 0);
  if (plataforma === 'kick') return RITMO_KICK_TEORICO;
  return null;
}

/**
 * A live está rendendo abaixo do esperado? `horas`: tamanho da janela em que o ritmo foi medido.
 * Devolve { esperado, pct } quando está abaixo, ou null (sem medida suficiente ou no ritmo).
 */
export function ritmoBaixo({ plataforma, pontosH, horas, comBau = true }) {
  const esperado = ritmoEsperado(plataforma, { comBau });
  if (!esperado || !(pontosH >= 0) || !(horas >= MIN_HORAS_RITMO)) return null;
  const pct = pontosH / esperado;
  return pct < LIMIAR_RITMO_BAIXO ? { esperado, pct } : null;
}

/**
 * `recompensas`: [{ tipo, custo }]. `saldo`/`pontosH`: os da live. `bonusAte`: { tipo: instante em que o bônus ativo acaba }.
 * Devolve [{ tipo, custo, pronto, horas, estimado, ativoAte }] na ordem do jogo.
 */
// `pacotes`: multiplicadores que o jogo oferece além do resgate simples (ex.: [3, 5, 10] = pacotes de 3, 5 e
// 10 vezes o tempo do bônus, pelo preço vezes a quantidade, sem desconto). Para cada bônus, a lista dos pacotes
// com o custo e se o saldo já paga, e o maior pacote que dá para pegar agora.
export function pacotesDoBonus(custo, pacotes = [], saldo = null) {
  const lista = [...new Set((Array.isArray(pacotes) ? pacotes : []).map(Number).filter((h) => Number.isInteger(h) && h > 1 && h <= 100))].sort((a, b) => a - b);
  const linhas = lista.map((vezes) => ({ vezes, custo: custo * vezes, pronto: saldo != null && saldo >= custo * vezes }));
  return { pacotes: linhas, maiorPronto: linhas.filter((p) => p.pronto).at(-1) ?? null };
}

export function previsaoDeResgate({ recompensas = [], saldo = null, pontosH = null, plataforma = 'twitch', bonusAte = {}, comBau = true, agora = Date.now(), pacotes = [] }) {
  const ritmo = pontosH > 0 ? pontosH : ritmoEsperado(plataforma, { comBau });
  const estimado = !(pontosH > 0);
  return recompensas
    .filter((r) => r && typeof r.tipo === 'string' && Number(r.custo) > 0)
    .map((r) => {
      const custo = Number(r.custo);
      const ate = Number(bonusAte?.[r.tipo]) || 0;
      const ativoAte = ate > agora ? ate : null;
      const pk = pacotesDoBonus(custo, pacotes, saldo);
      if (saldo == null) return { tipo: r.tipo, custo, pronto: false, horas: null, estimado, ativoAte, ...pk };
      const falta = custo - saldo;
      if (falta <= 0) return { tipo: r.tipo, custo, pronto: true, horas: 0, estimado: false, ativoAte, ...pk };
      return { tipo: r.tipo, custo, pronto: false, horas: ritmo ? falta / ritmo : null, estimado, ativoAte, ...pk };
    });
}
