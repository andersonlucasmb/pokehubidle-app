// Pontos de canal por dia (Twitch e Kick), para o histórico de 7, 30 e 90 dias. Sem Electron, para testar.
// Guarda { 'AAAA-MM-DD': { 'twitch:canal': [pontos, baus] } }, no dia do relógio do PC, e só os últimos 120 dias.

export const DIAS_GUARDADOS = 120;

/** Dia (AAAA-MM-DD) no fuso do PC. */
export function diaLocal(t = Date.now()) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const chaveValida = (k) => /^(twitch|kick):[\w.-]{1,40}$/.test(k);

/** Soma `pts` (e um baú, se for o caso) ao canal no dia. Devolve o próprio objeto. */
export function somarGanho(porDia, { dia, canal, pts, bau = false }) {
  const n = Math.round(Number(pts));
  if (!porDia || !dia || !chaveValida(canal) || !(n > 0) || n > 1_000_000) return porDia;
  const d = (porDia[dia] ??= {});
  const atual = Array.isArray(d[canal]) ? d[canal] : [0, 0];
  d[canal] = [atual[0] + n, atual[1] + (bau ? 1 : 0)];
  return porDia;
}

/** Tira os dias mais velhos que o limite e o que não tiver o formato esperado. */
export function limparPorDia(porDia, hoje = diaLocal(), dias = DIAS_GUARDADOS) {
  const limite = diaLocal(new Date(`${hoje}T12:00:00`).getTime() - dias * 86_400_000);
  const saida = {};
  for (const [dia, canais] of Object.entries(porDia ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || dia <= limite || !canais || typeof canais !== 'object') continue;
    const c = {};
    for (const [k, v] of Object.entries(canais)) if (chaveValida(k) && Array.isArray(v) && v[0] > 0) c[k] = [Math.round(v[0]), Math.round(v[1] || 0)];
    if (Object.keys(c).length) saida[dia] = c;
  }
  return saida;
}

/**
 * Primeira vez: monta os dias a partir das leituras de saldo já gravadas ({ 'twitch:canal': [[em, saldo], ...] }).
 * Soma só as subidas (resgate derruba o saldo, mas não apaga o que foi ganho) e ignora saltos de mais de
 * 6 h entre leituras (hub fechado: o que subiu nesse meio não dá para saber de que dia foi).
 */
export function porDiaDoHistorico(historico, { maxBuraco = 6 * 3_600_000 } = {}) {
  const porDia = {};
  for (const [canal, leituras] of Object.entries(historico ?? {})) {
    if (!chaveValida(canal) || !Array.isArray(leituras)) continue;
    for (let i = 1; i < leituras.length; i++) {
      const [em0, s0] = leituras[i - 1] ?? [];
      const [em1, s1] = leituras[i] ?? [];
      if (![em0, s0, em1, s1].every(Number.isFinite) || em1 - em0 > maxBuraco || s1 <= s0) continue;
      somarGanho(porDia, { dia: diaLocal(em1), canal, pts: s1 - s0 });
    }
  }
  return porDia;
}

/**
 * Resumo de um período que termina hoje.
 *  plataforma: 'todas' | 'twitch' | 'kick'
 *  → { dias: [{ dia, pts }], total, media, melhor: { dia, pts } | null, porCanal: [{ canal, plataforma, nome, pts, baus }] }
 */
export function resumoDoPeriodo(porDia, { dias = 30, hoje = diaLocal(), plataforma = 'todas' } = {}) {
  const base = new Date(`${hoje}T12:00:00`).getTime();
  const lista = [];
  const canais = new Map();
  for (let i = dias - 1; i >= 0; i--) {
    const dia = diaLocal(base - i * 86_400_000);
    let pts = 0;
    for (const [k, [p, b]] of Object.entries(porDia?.[dia] ?? {})) {
      const [plat, nome] = k.split(':');
      if (plataforma !== 'todas' && plat !== plataforma) continue;
      pts += p;
      const c = canais.get(k) ?? { canal: k, plataforma: plat, nome, pts: 0, baus: 0 };
      c.pts += p;
      c.baus += b || 0;
      canais.set(k, c);
    }
    lista.push({ dia, pts });
  }
  const total = lista.reduce((s, d) => s + d.pts, 0);
  const comPontos = lista.filter((d) => d.pts > 0);
  const melhor = comPontos.reduce((m, d) => (!m || d.pts > m.pts ? d : m), null);
  return {
    dias: lista, total, media: comPontos.length ? Math.round(total / comPontos.length) : 0, diasComPontos: comPontos.length,
    melhor, porCanal: [...canais.values()].sort((a, b) => b.pts - a.pts),
  };
}

/** Pontos de hoje por plataforma: { twitch, kick }. */
export function pontosDeHoje(porDia, hoje = diaLocal()) {
  const r = { twitch: 0, kick: 0 };
  for (const [k, [p]] of Object.entries(porDia?.[hoje] ?? {})) {
    const plat = k.split(':')[0];
    if (plat in r) r[plat] += p;
  }
  return r;
}
