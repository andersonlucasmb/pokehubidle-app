// Objetivos: a sua lista de tarefas do dia e da semana, marcada por conta, que zera sozinha. Sem Electron.
// Horários de Brasília (UTC−3 o ano todo): todo dia às 18:00 (a virada do jogo: Prey, tipo do dia, Torre),
// todo dia à meia-noite (o Passe de Batalha) ou toda segunda à meia-noite.

import { FUSO_BRASILIA_MS } from './lembretes.js';

const HORA = 3_600_000;
const DIA = 24 * HORA;
export const VIRADAS = {
  '18h': 'todo dia às 18:00',
  '0h': 'todo dia à meia-noite',
  semana: 'toda segunda à meia-noite',
};
export const MAX_OBJETIVOS = 30;
export const AVISO_ANTES_MS = HORA;

/** Começo e fim do período de agora para um tipo de virada: { chave, inicio, fim }. */
export function periodo(zera, t = Date.now()) {
  const local = t + FUSO_BRASILIA_MS;
  let inicioLocal;
  if (zera === '18h') inicioLocal = Math.floor((local - 18 * HORA) / DIA) * DIA + 18 * HORA;
  else if (zera === 'semana') {
    const meiaNoite = Math.floor(local / DIA) * DIA;
    const diaDaSemana = new Date(meiaNoite).getUTCDay(); // 0 = domingo
    inicioLocal = meiaNoite - ((diaDaSemana + 6) % 7) * DIA;
  } else inicioLocal = Math.floor(local / DIA) * DIA;
  const duracao = zera === 'semana' ? 7 * DIA : DIA;
  const inicio = inicioLocal - FUSO_BRASILIA_MS;
  return { chave: `${zera}:${new Date(inicioLocal).toISOString().slice(0, 16)}`, inicio, fim: inicio + duracao };
}

const limpaTexto = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
const limpaNick = (s) => String(s ?? '').slice(0, 40);

/** Lista gravada → lista válida. */
export function normalizarObjetivos(bruto = {}) {
  const itens = (Array.isArray(bruto.itens) ? bruto.itens : []).map((i) => ({
    id: /^[\w-]{1,24}$/.test(String(i?.id ?? '')) ? String(i.id) : null,
    texto: limpaTexto(i?.texto),
    zera: i?.zera in VIRADAS ? i.zera : '18h',
    contas: Array.isArray(i?.contas) ? [...new Set(i.contas.map(limpaNick).filter(Boolean))] : null, // null = todas
  })).filter((i) => i.id && i.texto).slice(0, MAX_OBJETIVOS);
  const ids = new Set(itens.map((i) => i.id));
  const feitos = {};
  for (const [id, porConta] of Object.entries(bruto.feitos ?? {})) {
    if (!ids.has(id) || !porConta || typeof porConta !== 'object') continue;
    feitos[id] = Object.fromEntries(Object.entries(porConta).filter(([n, k]) => limpaNick(n) && typeof k === 'string').map(([n, k]) => [limpaNick(n), k.slice(0, 40)]));
  }
  return { itens, feitos };
}

export const contasDoItem = (item, nicks) => (item.contas ? nicks.filter((n) => item.contas.includes(n)) : nicks);
export const feito = (obj, item, nick, t = Date.now()) => obj.feitos?.[item.id]?.[nick] === periodo(item.zera, t).chave;

/** Marca ou desmarca um objetivo numa conta (no período de agora). Devolve um objeto novo. */
export function marcar(obj, id, nick, sim, t = Date.now()) {
  const item = obj.itens.find((i) => i.id === id);
  if (!item || !limpaNick(nick)) return obj;
  const feitos = { ...obj.feitos, [id]: { ...(obj.feitos[id] ?? {}) } };
  if (sim) feitos[id][nick] = periodo(item.zera, t).chave;
  else delete feitos[id][nick];
  return { ...obj, feitos };
}

/** Para a tela: cada item com o prazo e o que falta em cada conta. */
export function quadroDeObjetivos(obj, nicks, t = Date.now()) {
  return obj.itens.map((item) => {
    const p = periodo(item.zera, t);
    const contas = contasDoItem(item, nicks).map((nick) => ({ nick, feito: feito(obj, item, nick, t) }));
    return { ...item, virada: VIRADAS[item.zera], fim: p.fim, faltaMs: p.fim - t, contas, pendentes: contas.filter((c) => !c.feito).map((c) => c.nick) };
  });
}

/** Condições para o Vigia: 1 h antes de zerar, se alguma conta ainda não marcou. */
export function condicoesDeObjetivos(obj, nicks, t = Date.now()) {
  return quadroDeObjetivos(obj, nicks, t).filter((q) => q.pendentes.length).map((q) => ({
    chave: `objetivo:${q.id}:${periodo(q.zera, t).chave}`, tipo: 'objetivos', ativo: q.faltaMs > 0 && q.faltaMs <= AVISO_ANTES_MS, esperarMs: 0, rearmar: false,
    titulo: `Objetivo vence em ${Math.max(1, Math.round(q.faltaMs / 60_000))} min`,
    texto: `${q.texto}: falta marcar em ${q.pendentes.join(', ')}.`, alvo: 'objetivos',
  }));
}

/** Sugestões para começar a lista (a pessoa escolhe; nada entra sozinho). */
export const SUGESTOES = [
  { texto: 'Resgatar o Passe de Batalha', zera: '0h' },
  { texto: 'Roletada grátis do Prey', zera: '18h' },
  { texto: 'Entrada da Torre Eterna', zera: '18h' },
];
