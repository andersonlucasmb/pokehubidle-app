// Voto diário no IdleHub: o jogo dá diamantes a cada tantos votos. O hub só CONSULTA a situação (POST
// /idlehub/me com a sessão, a mesma leitura que a janela "Votar" do jogo faz) e avisa quando libera. Votar é com
// você: o botão abre a página do voto no seu navegador. Sem Electron.

export const CONSULTA_A_CADA_MS = 30 * 60_000;
export const CONSULTA_MIN_MS = 5 * 60_000;

const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** Resposta do jogo → o que o hub guarda. */
export function lerVoto(d, agora = Date.now()) {
  if (!d || typeof d !== 'object') return null;
  let url = null;
  try {
    const u = new URL(String(d.url ?? ''));
    if (u.protocol === 'https:' && !u.username && !u.password) url = u.toString();
  } catch { url = null; }
  return {
    em: agora,
    ativo: !!d.ativo,
    prontoEm: agora + Math.max(0, n(d.esperaMs)),
    url,
    identificador: String(d.identificador ?? '').slice(0, 40) || null,
    votos: n(d.votos),
    diamantes: n(d.diamantes),
    votosPorDiamante: Math.max(1, n(d.votosPorDiamante) || 1),
    noPar: n(d.noPar),
    porPar: n(d.porPar),
  };
}

/** Consultar de novo? (a cada 30 min; logo que a espera acabar; nunca mais que uma vez a cada 5 min) */
export function precisaConsultarVoto(v, agora = Date.now(), forcar = false) {
  if (!v) return true;
  if (agora - v.em < CONSULTA_MIN_MS) return false;
  if (forcar) return true;
  if (v.ativo && v.prontoEm > v.em && agora >= v.prontoEm) return true;
  return agora - v.em >= CONSULTA_A_CADA_MS;
}

/** Para a tela. */
export function situacaoDoVoto(v, agora = Date.now()) {
  if (!v) return { estado: 'lendo' };
  if (!v.ativo) return { estado: 'desligado', ...v };
  const falta = v.prontoEm - agora;
  return { ...v, estado: falta > 0 ? 'esperando' : 'pronto', faltaMs: Math.max(0, falta), faltamVotos: Math.max(0, v.votosPorDiamante - v.noPar) };
}

/** Condições para o Vigia: uma por conta, ativa enquanto o voto está liberado. */
export function condicoesDoVoto(votos, agora = Date.now()) {
  return Object.entries(votos ?? {}).filter(([, v]) => v?.ativo).map(([nick, v]) => ({
    chave: `voto:${nick}`, tipo: 'voto', ativo: agora >= v.prontoEm, esperarMs: 0,
    titulo: `${nick}: voto liberado`, texto: 'Já dá para votar no IdleHub de novo. O hub abre a página; o voto é você quem faz.', alvo: 'voto',
  }));
}
