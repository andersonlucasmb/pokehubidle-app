// Atividade: os últimos 60 avisos do hub, para ver o que aconteceu enquanto você não olhava. Sem Electron.
// Entra todo aviso de um tipo ligado nas Preferências, mesmo os que não viraram notificação (hub na tela).

export const MAX_ATIVIDADE = 60;

/** Lista gravada → lista válida (mais novo primeiro). */
export function normalizarAtividade(bruto) {
  const lista = Array.isArray(bruto?.lista) ? bruto.lista : [];
  return {
    lista: lista.filter((a) => a && Number.isFinite(a.em) && a.titulo).slice(0, MAX_ATIVIDADE).map((a) => ({
      em: a.em, tipo: String(a.tipo ?? '').slice(0, 20), titulo: String(a.titulo).slice(0, 200), texto: String(a.texto ?? '').slice(0, 400), alvo: typeof a.alvo === 'string' ? a.alvo.slice(0, 40) : null,
      nick: typeof a.nick === 'string' && a.nick ? a.nick.slice(0, 40) : null,
    })),
    vistoEm: Number.isFinite(bruto?.vistoEm) ? bruto.vistoEm : 0,
    // Quando cada conta foi vista (a aba dela aberta no hub): zera o contador de avisos daquela conta.
    vistoPorConta: Object.fromEntries(Object.entries(bruto?.vistoPorConta ?? {}).filter(([k, v]) => typeof k === 'string' && Number.isFinite(v)).slice(0, 20)),
  };
}

/** Acrescenta um aviso (mais novo primeiro). Avisos iguais em menos de 1 min contam como um só. */
export function anotarAtividade(at, aviso, em = Date.now()) {
  const novo = { em, tipo: String(aviso.tipo ?? ''), titulo: String(aviso.titulo ?? '').slice(0, 200), texto: String(aviso.texto ?? '').slice(0, 400), alvo: aviso.alvo ?? null, nick: aviso.nick ?? null };
  if (!novo.titulo) return at;
  const ultimo = at.lista[0];
  if (ultimo && ultimo.titulo === novo.titulo && ultimo.texto === novo.texto && em - ultimo.em < 60_000) return at;
  return { ...at, lista: [novo, ...at.lista].slice(0, MAX_ATIVIDADE) };
}

/** Quantos chegaram depois da última vez que a lista foi aberta. */
export const naoVistos = (at) => at.lista.filter((a) => a.em > at.vistoEm).length;

/**
 * De qual conta é o aviso: o `nick` que ele já traz, o alvo (quando é o nick de uma conta) ou o começo do
 * título ("PernasTortas: voto liberado"). Avisos de várias contas ou do hub inteiro ficam sem conta (null).
 */
export function nickDoAviso(aviso, nicks = []) {
  if (aviso?.nick && nicks.includes(aviso.nick)) return aviso.nick;
  if (aviso?.alvo && nicks.includes(aviso.alvo)) return aviso.alvo;
  const titulo = String(aviso?.titulo ?? '');
  return [...nicks].sort((a, b) => b.length - a.length).find((n) => titulo.startsWith(`${n}:`)) ?? null;
}

/** Avisos novos por conta: os que chegaram depois da última vez que a lista ou a aba da conta foi vista. */
export function naoVistosPorConta(at) {
  const r = {};
  for (const a of at.lista) {
    if (!a.nick) continue;
    if (a.em > Math.max(at.vistoEm ?? 0, at.vistoPorConta?.[a.nick] ?? 0)) r[a.nick] = (r[a.nick] ?? 0) + 1;
  }
  return r;
}

/** Marca a conta como vista agora (o contador dela zera). */
export const verConta = (at, nick, em = Date.now()) => ({ ...at, vistoPorConta: { ...(at.vistoPorConta ?? {}), [nick]: em } });
