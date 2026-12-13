// Histórico por conta, dia a dia (até 90 dias): XP, ouro, abates, capturas, shinies, tempo online e o
// desempenho de cada hunt. Mais a linha do tempo das quedas (caiu, voltou em N s, aberta em outro lugar).
// Gravado em dados/historico.json. Sem Electron: quem chama passa os números e o relógio.

export const DIAS_GUARDADOS = 90;
export const MAX_EVENTOS = 60;
const CAMPOS = ['xpTr', 'xpPk', 'ouro', 'abates', 'capturas', 'shinies', 'ms'];

const num = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);

/** Lista gravada → histórico válido. */
export function normalizarHistorico(bruto) {
  const dias = {};
  for (const [dia, contas] of Object.entries(bruto?.dias ?? {})) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !contas || typeof contas !== 'object') continue;
    dias[dia] = {};
    for (const [nick, v] of Object.entries(contas)) {
      if (typeof nick !== 'string' || !v || typeof v !== 'object') continue;
      const linha = Object.fromEntries(CAMPOS.map((k) => [k, num(v[k])]));
      linha.hunts = {};
      for (const [slug, hv] of Object.entries(v.hunts ?? {})) {
        if (typeof slug === 'string' && /^[\w-]{1,80}$/.test(slug)) linha.hunts[slug] = { abates: num(hv?.abates), xp: num(hv?.xp), ouro: num(hv?.ouro), ms: num(hv?.ms) };
      }
      dias[dia][nick.slice(0, 40)] = linha;
    }
  }
  const quedas = {};
  for (const [nick, lista] of Object.entries(bruto?.quedas ?? {})) {
    if (!Array.isArray(lista)) continue;
    quedas[nick.slice(0, 40)] = lista.filter((e) => e && Number.isFinite(e.em) && typeof e.tipo === 'string').slice(-MAX_EVENTOS)
      .map((e) => ({ em: e.em, tipo: e.tipo.slice(0, 30), ...(Number.isFinite(e.ms) ? { ms: e.ms } : {}), ...(e.motivo ? { motivo: String(e.motivo).slice(0, 120) } : {}) }));
  }
  return { dias, quedas };
}

/**
 * Soma o que a conta ganhou desde a última anotação. `delta`: { xpTr, xpPk, ouro, abates, capturas, shinies, ms }.
 * `hunt`: o slug da hunt de agora (o ganho entra também nela).
 */
export function anotarDeltas(h, { nick, dia, delta = {}, hunt = null }) {
  if (!nick || !dia) return h;
  const doDia = (h.dias[dia] ??= {});
  const linha = (doDia[nick] ??= { ...Object.fromEntries(CAMPOS.map((k) => [k, 0])), hunts: {} });
  for (const k of CAMPOS) linha[k] += num(delta[k]);
  if (hunt && /^[\w-]{1,80}$/.test(hunt) && (num(delta.abates) || num(delta.ms))) {
    const hv = (linha.hunts[hunt] ??= { abates: 0, xp: 0, ouro: 0, ms: 0 });
    hv.abates += num(delta.abates); hv.xp += num(delta.xpTr); hv.ouro += num(delta.ouro); hv.ms += num(delta.ms);
  }
  return h;
}

/** Diferença entre duas leituras das métricas da sessão (se a sessão recomeçou, vale a leitura nova inteira). */
export function deltaDasMetricas(antes, agora) {
  const campos = { xpTr: 'xpTreinador', xpPk: 'xpPokemon', ouro: 'ouro', abates: 'abates', capturas: 'capturas', shinies: 'shinies' };
  const recomecou = !antes || num(agora?.abates) < num(antes?.abates) || num(agora?.xpTreinador) < num(antes?.xpTreinador);
  return Object.fromEntries(Object.entries(campos).map(([k, c]) => [k, recomecou ? num(agora?.[c]) : Math.max(0, num(agora?.[c]) - num(antes?.[c]))]));
}

/** Tira os dias mais velhos que o limite. `hoje`: 'AAAA-MM-DD'. */
export function podarHistorico(h, hoje, dias = DIAS_GUARDADOS) {
  const limite = somarDias(hoje, -(dias - 1));
  for (const dia of Object.keys(h.dias)) if (dia < limite) delete h.dias[dia];
  return h;
}

export function somarDias(dia, n) {
  const d = new Date(`${dia}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/**
 * Linha do tempo: caiu (de online para reconectando), voltou (de volta a online, com quanto tempo ficou fora)
 * e as saídas que pedem você (aberta em outro lugar, bloqueada, sessão vencida, excluída).
 */
export function anotarStatus(h, { nick, de, para, motivo = '', em = Date.now() }) {
  if (!nick || de === para) return h;
  const lista = (h.quedas[nick] ??= []);
  const ultimo = lista[lista.length - 1];
  if (para === 'reconectando' && de === 'online') lista.push({ em, tipo: 'caiu', ...(motivo ? { motivo: String(motivo).slice(0, 120) } : {}) });
  else if (para === 'online' && ultimo && ['caiu', 'aberta-em-outro-lugar', 'bloqueada'].includes(ultimo.tipo)) lista.push({ em, tipo: 'voltou', ms: Math.max(0, em - ultimo.em) });
  else if (['aberta-em-outro-lugar', 'bloqueada', 'sessao-invalida', 'excluida'].includes(para)) lista.push({ em, tipo: para, ...(motivo ? { motivo: String(motivo).slice(0, 120) } : {}) });
  if (lista.length > MAX_EVENTOS) lista.splice(0, lista.length - MAX_EVENTOS);
  return h;
}

/**
 * O que a aba Histórico mostra para a conta: os últimos `dias` (o mais velho primeiro, com zero nos dias sem
 * nada), os totais, a média por dia com conta online e as hunts ordenadas pelo XP por hora.
 */
export function resumoDoHistorico(h, nick, { dias = 30, hoje }) {
  const lista = [];
  for (let i = dias - 1; i >= 0; i--) {
    const dia = somarDias(hoje, -i);
    const v = h.dias[dia]?.[nick];
    lista.push({ dia, ...Object.fromEntries(CAMPOS.map((k) => [k, v?.[k] ?? 0])) });
  }
  const totais = Object.fromEntries(CAMPOS.map((k) => [k, lista.reduce((s, d) => s + d[k], 0)]));
  const ativos = lista.filter((d) => d.ms > 0 || d.abates > 0).length;
  const hunts = {};
  for (const d of lista) {
    for (const [slug, hv] of Object.entries(h.dias[d.dia]?.[nick]?.hunts ?? {})) {
      const t = (hunts[slug] ??= { slug, abates: 0, xp: 0, ouro: 0, ms: 0, dias: 0 });
      t.abates += hv.abates; t.xp += hv.xp; t.ouro += hv.ouro; t.ms += hv.ms; t.dias += 1;
    }
  }
  const porHora = (v, ms) => (ms >= 5 * 60_000 ? v / (ms / 3_600_000) : null);
  const listaHunts = Object.values(hunts)
    .map((t) => ({ ...t, xpH: porHora(t.xp, t.ms), ouroH: porHora(t.ouro, t.ms), abatesH: porHora(t.abates, t.ms) }))
    .sort((a, b) => (b.xpH ?? -1) - (a.xpH ?? -1) || b.ms - a.ms);
  return { dias: lista, totais, diasAtivos: ativos, mediaPorDia: ativos ? Object.fromEntries(CAMPOS.map((k) => [k, totais[k] / ativos])) : null, hunts: listaHunts };
}

/** Os eventos de queda da conta, o mais novo primeiro. */
export const quedasDaConta = (h, nick, n = 30) => [...(h.quedas[nick] ?? [])].reverse().slice(0, n);

/**
 * As contas lado a lado no período: totais, horas online, XP e ouro por hora online e quantas quedas.
 * Devolve [{ nick, totais, horas, xpH, ouroH, capturasDia, diasAtivos, quedas }] na ordem de `nicks`.
 */
export function comparativoDasContas(h, nicks, { dias = 30, hoje }) {
  const desde = new Date(`${somarDias(hoje, -(dias - 1))}T00:00:00`).getTime();
  return nicks.map((nick) => {
    const r = resumoDoHistorico(h, nick, { dias, hoje });
    const horas = r.totais.ms / 3_600_000;
    const porHora = (v) => (horas >= 0.25 ? v / horas : null);
    const quedas = (h.quedas[nick] ?? []).filter((e) => e.em >= desde && e.tipo === 'caiu').length;
    return { nick, totais: r.totais, horas, xpH: porHora(r.totais.xpTr), ouroH: porHora(r.totais.ouro), diasAtivos: r.diasAtivos, quedas };
  });
}
