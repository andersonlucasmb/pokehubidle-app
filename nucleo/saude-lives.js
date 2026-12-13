// Saúde das lives: uma live no ar que passa tempo demais sem ganhar ponto nenhum está com problema
// (player travado ou pausado, aviso de "ainda está assistindo?", página que caiu, chat que parou de ler).
// O hub recarrega o player e o chat daquele lugar. Sem Electron, para dar para testar.
//
// Limites, pelo ritmo medido no hub em 25/11: Twitch +10 a cada 5 min (mais o baú a cada 15); Kick +10 a
// cada 6 a 7 min (lida a cada 1 ou 3 min). O limite deixa folga de 3 ciclos para não recarregar à toa.
export const LIMITE_SEM_PONTOS_MIN = { twitch: 16, kick: 25 };
export const JANELA_RECUPERACOES_MS = 2 * 3_600_000;
export const RECUPERACOES_PARA_AVISAR = 3;

/**
 * Se o lugar precisa ser recarregado agora. Conta a partir do mais recente entre: a live começar no lugar,
 * o último ponto ganho e a última recarga (depois de recarregar, espera outro ciclo inteiro).
 * Não mexe em lugar sem live, com a janela Assistir aberta (você está vendo) ou com a plataforma desconectada.
 */
export function precisaRecuperar({ plataforma, canal, assistindo = false, logado = null, desde = 0, ultimoGanhoEm = 0, ultimaRecuperacaoEm = 0, agora = Date.now() }) {
  if (!canal || assistindo || logado === false) return null;
  const limite = LIMITE_SEM_PONTOS_MIN[plataforma];
  if (!limite) return null;
  const base = Math.max(desde || 0, ultimoGanhoEm || 0, ultimaRecuperacaoEm || 0);
  if (!base || agora - base < limite * 60_000) return null;
  const semPontos = agora - Math.max(desde || 0, ultimoGanhoEm || 0);
  return { minutosSemPontos: Math.round(semPontos / 60_000) };
}

/** Recargas dentro da janela (as mais velhas saem). */
export function recuperacoesRecentes(lista = [], agora = Date.now(), janela = JANELA_RECUPERACOES_MS) {
  return lista.filter((t) => agora - t <= janela);
}
