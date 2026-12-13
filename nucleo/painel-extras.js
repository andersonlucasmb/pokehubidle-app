// Extras da tela da 1.1.2 (ideias do Hubzy e de outros hubs, dentro das regras do hub). Sem Electron.
//  - o bônus de XP somado, com cada parte;
//  - o ritmo da conta: próximo nível do treinador e do pokémon, e a próxima hunt que libera;
//  - conta online e na hunt, mas sem abates (dados parados);
//  - último resgate de pontos das lives (o saldo caiu de uma leitura para a outra);
//  - meta de pontos por canal.

/** Bônus de XP em % (treinador e pokémon) e cada parte, a partir de bonusDeXp/bonusDaConta. */
export function resumoDoBonusXp(bonus) {
  if (!bonus) return null;
  const pct = (m) => Math.round((Number(m) - 1) * 1000) / 10;
  const itens = (bonus.itens ?? []).filter((i) => Number(i.mult) > 1)
    .map((i) => ({ nome: String(i.nome), pct: pct(i.mult), quem: i.quem ?? 'ambos', ate: i.ate ?? null }));
  return { treinador: pct(bonus.treinador ?? 1), pokemon: pct(bonus.pokemon ?? 1), itens };
}

/** A próxima hunt que libera com o nível do treinador (a de menor nível acima do atual). */
export function proximaHunt(hunts, nivelTreinador) {
  const n = Number(nivelTreinador);
  if (!Number.isFinite(n)) return null;
  let melhor = null;
  for (const h of Array.isArray(hunts) ? hunts : []) {
    const nv = Number(h?.nivel);
    if (!(nv > n)) continue;
    if (!melhor || nv < melhor.nivel) melhor = { slug: h.slug, nome: h.nome ?? h.slug, nivel: nv };
  }
  return melhor;
}

/**
 * Abates parados: guarda, por conta, quando os abates mudaram pela última vez.
 * `ver(nick, { cacando, abates, agora })` → minutos sem abate (0 quando não está caçando).
 */
export class AbatesParados {
  constructor() { this.porConta = new Map(); }
  ver(nick, { cacando, abates, agora = Date.now() }) {
    const a = Number(abates) || 0;
    const v = this.porConta.get(nick);
    if (!cacando || !v || v.abates !== a) {
      this.porConta.set(nick, { abates: a, desde: agora });
      return 0;
    }
    return Math.floor((agora - v.desde) / 60_000);
  }
}
export const MINUTOS_SEM_ABATE = 10;

/**
 * Resgate de pontos: o saldo caiu entre duas leituras próximas (até 30 min). Quedas pequenas não contam
 * (arredondamento da leitura da Kick, "1,2 mil" → 1.150).
 */
export function resgateNoSaldo(anterior, agora, { minimo = 100, janelaMs = 30 * 60_000 } = {}) {
  if (!Array.isArray(anterior) || !Array.isArray(agora)) return null;
  const [t0, s0] = anterior;
  const [t1, s1] = agora;
  if (!Number.isFinite(s0) || !Number.isFinite(s1) || t1 - t0 > janelaMs || t1 < t0) return null;
  const pts = s0 - s1;
  return pts >= minimo ? { pts, em: t1 } : null;
}

// ---------- metas de pontos por canal ----------
const CHAVE_CANAL = /^(twitch|kick):[a-z0-9_]{1,40}$/;
export function normalizarMetas(m) {
  const r = {};
  for (const [k, v] of Object.entries(m && typeof m === 'object' ? m : {})) {
    const n = Math.floor(Number(v));
    if (CHAVE_CANAL.test(k) && n > 0 && n <= 1e9) r[k] = n;
  }
  return r;
}
export function definirMeta(metas, canal, valor) {
  const r = { ...normalizarMetas(metas) };
  const k = String(canal ?? '').toLowerCase();
  if (!CHAVE_CANAL.test(k)) return r;
  const n = Math.floor(Number(valor));
  if (n > 0 && n <= 1e9) r[k] = n;
  else delete r[k];
  return r;
}
/** Progresso da meta: { meta, saldo, falta, pct, dias } (dias: no ritmo médio por dia do canal; null sem ritmo). */
export function progressoDaMeta({ meta, saldo, porDia }) {
  if (!(meta > 0)) return null;
  const s = Number.isFinite(saldo) ? saldo : null;
  if (s == null) return { meta, saldo: null, falta: null, pct: null, dias: null };
  const falta = Math.max(0, meta - s);
  return { meta, saldo: s, falta, pct: Math.min(1, s / meta), dias: falta === 0 ? 0 : porDia > 0 ? falta / porDia : null };
}
