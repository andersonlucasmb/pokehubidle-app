// Treinadores online: o mesmo número que a tela do jogo mostra no canto (GET /saude, público, sem login) e, quando
// você abre os detalhes, a janela "Treinadores online" (pedido online.unicos, só leitura) com pessoas únicas e o
// recorde. Sem Electron, para dar para testar.

export const LER_ONLINE_A_CADA_MS = 60_000; // a tela do jogo também lê a cada minuto
export const DETALHES_VALEM_MS = 60_000; // a janela do jogo pede de novo depois de 1 min

const inteiro = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.floor(Number(v)) : null);

/** Lê /saude. → { online, versao, em } ou null. */
export async function lerOnline({ buscar, origem = 'https://pokeidle.io', agora = Date.now() } = {}) {
  if (typeof buscar !== 'function') return null;
  const r = await buscar(`${origem}/saude`, { headers: { Accept: 'application/json' } });
  if (!r?.ok) return null;
  const j = await r.json().catch(() => null);
  const online = inteiro(j?.online);
  if (online == null) return null;
  return { online, versao: typeof j.versao === 'string' ? j.versao.slice(0, 20) : null, em: agora };
}

/** Resposta { t: 'onlineUnicos', ... } limpa: pessoas únicas, contas por pessoa, países e o recorde. */
export function limparOnlineUnicos(m, agora = Date.now()) {
  if (!m || typeof m !== 'object' || m.erro) return null;
  const rec = (x) => (x && inteiro(x.n) != null ? { n: inteiro(x.n), em: Number(x.em) || null } : null);
  return {
    em: agora,
    total: inteiro(m.total),
    unicos: inteiro(m.unicos),
    porContas: (Array.isArray(m.porContas) ? m.porContas : []).slice(0, 4).map((v) => inteiro(v) ?? 0),
    paises: inteiro(m.nPaises) ?? (Array.isArray(m.paises) ? m.paises.length : null),
    recorde: m.recorde ? { treinadores: rec(m.recorde.treinadores), unicos: rec(m.recorde.unicos) } : null,
  };
}

/** Texto curto para o topo: "1.234 online". */
export const textoOnline = (o) => (o?.online != null ? `${o.online.toLocaleString('pt-BR')} online` : '');
