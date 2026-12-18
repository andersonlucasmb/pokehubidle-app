// Automações do próprio jogo (arremessar bola, poção e revive automáticos): o hub mostra e muda as mesmas
// opções do painel "Automações" da tela oficial, pelo mesmo comando (auto.set, que leva o conjunto inteiro).
// O jogo só deixa ligar a bola automática com VIP ativo; o hub segue a mesma regra.

// Campos que a tela oficial manda no auto.set (shared/auto-set.mjs do cliente).
export const CAMPOS_AUTO_SET = Object.freeze([
  'autoBallAteCapturar', 'autoBallSemParar', 'autoBall',
  'ballIds',
  'autoRevive', 'reviveIds',
  'autoPotion', 'potionIds',
  'hpLimiar',
  'autoVoltarHunt',
  'pvpAutoFila',
]);
const BOOLEANOS = ['autoBallAteCapturar', 'autoBallSemParar', 'autoBall', 'autoRevive', 'autoPotion', 'autoVoltarHunt', 'pvpAutoFila'];
const LISTAS = ['ballIds', 'reviveIds', 'potionIds'];
export const LIMIAR_HP_PADRAO = 0.3;

// VIP permanente: o jogo grava a data de 2999 (shared/convites.mjs: a partir de 2126 conta como permanente).
const VIP_PERMANENTE_LIMIAR = Date.UTC(2126, 0, 1);

/**
 * VIP da conta (loja.vip / loja.vipAte) e, à parte, o Passe Premium (passe.vipAte). São produtos diferentes
 * (Termos do jogo): só o VIP dá o bônus de XP e a bola automática; o Passe Premium libera a trilha Premium do Passe.
 */
export function infoVip(conta, agora = Date.now()) {
  const ate = Number(conta?.loja?.vipAte) || 0;
  const ativo = !!conta?.loja?.vip || ate > agora;
  const passeAte = Number(conta?.passe?.vipAte) || 0;
  return {
    ativo,
    ate: ativo && ate > 0 ? ate : null,
    permanente: ativo && ate >= VIP_PERMANENTE_LIMIAR,
    passe: passeAte > agora ? { ate: passeAte } : null,
  };
}

/** Limiar de HP da poção em %, como o controle do jogo (de 10 em 10, entre 10 e 100). */
export function limiarPct(v) {
  const pct = Math.round(Number(v) * 100);
  if (!Number.isFinite(pct) || pct < 10 || pct > 100) return Math.round(LIMIAR_HP_PADRAO * 100);
  return Math.round(pct / 10) * 10;
}

/**
 * O pacote do auto.set: o conjunto atual das automações da conta com a mudança por cima, igual à tela oficial.
 * Os quatro interruptores e a lista de bolas vão sempre (a tela manda sempre o conjunto inteiro).
 */
export function pacoteAutoSet(automation, patch = {}) {
  const auto = automation && typeof automation === 'object' ? automation : {};
  const campos = {};
  for (const campo of CAMPOS_AUTO_SET) if (Object.hasOwn(auto, campo)) campos[campo] = auto[campo];
  const p = { t: 'auto.set', ...campos, ...patch };
  for (const k of ['autoBallSemParar', 'autoBallAteCapturar', 'autoRevive', 'autoPotion']) p[k] = !!p[k];
  p.ballIds = Array.isArray(p.ballIds) ? p.ballIds : [];
  return p;
}

/**
 * Confere uma mudança pedida pela janela: só campos do auto.set, com o tipo certo e ids que existem no
 * catálogo. Bola automática ligada só com VIP. Devolve { ok, patch } ou { ok: false, motivo }.
 *  validos: { bolas: Set, revives: Set, pocoes: Set } de ids aceitos; vip: boolean.
 */
export function conferirMudanca(pedido, { vip = false, validos = {} } = {}) {
  if (!pedido || typeof pedido !== 'object') return { ok: false, motivo: 'pedido vazio' };
  const patch = {};
  for (const [k, v] of Object.entries(pedido)) {
    if (!CAMPOS_AUTO_SET.includes(k)) return { ok: false, motivo: `campo desconhecido: ${k}` };
    if (BOOLEANOS.includes(k)) {
      if (typeof v !== 'boolean') return { ok: false, motivo: `${k} precisa ser ligado ou desligado` };
      patch[k] = v;
    } else if (LISTAS.includes(k)) {
      const conj = { ballIds: validos.bolas, reviveIds: validos.revives, potionIds: validos.pocoes }[k];
      if (!Array.isArray(v) || v.length > 20 || !v.every((id) => Number.isInteger(id) && id > 0 && (!conj || conj.has(id)))) return { ok: false, motivo: `lista inválida em ${k}` };
      patch[k] = [...new Set(v)];
    } else if (k === 'hpLimiar') {
      const pct = Math.round(Number(v) * 100);
      if (!Number.isFinite(pct) || pct < 10 || pct > 100 || pct % 10) return { ok: false, motivo: 'o limiar vai de 10% a 100%, de 10 em 10' };
      patch[k] = pct / 100;
    }
  }
  if ((patch.autoBallSemParar || patch.autoBallAteCapturar || patch.autoBall) && !vip) {
    return { ok: false, motivo: 'a bola automática é do VIP: o jogo só liga com VIP ativo' };
  }
  // Os dois modos da bola são exclusivos, como na tela oficial.
  if (patch.autoBallSemParar) patch.autoBallAteCapturar = false;
  if (patch.autoBallAteCapturar) patch.autoBallSemParar = false;
  return Object.keys(patch).length ? { ok: true, patch } : { ok: false, motivo: 'nada para mudar' };
}

/**
 * O que a janela mostra: VIP, os interruptores e as escolhas com a quantidade na bolsa.
 *  catalogoBolas: [{ id, nome, catchRate }] do welcome; itens: lista do catálogo ({ id, name, category, npcPrice }).
 */
export function estadoAutomacoes(conta, { catalogoBolas = [], itens = [], agora = Date.now() } = {}) {
  const a = conta?.automation && typeof conta.automation === 'object' ? conta.automation : {};
  const vip = infoVip(conta, agora);
  const ateCaptura = !!a.autoBallAteCapturar;
  const semParar = !!a.autoBallSemParar || (!!a.autoBall && !ateCaptura);
  const qtdBola = (id) => Number(conta?.balls?.[id] ?? conta?.balls?.[String(id)]) || 0;
  const qtdItem = (id) => Number(conta?.items?.[id] ?? conta?.items?.[String(id)]) || 0;
  // Como o jogo: os escolhidos primeiro, depois os do catálogo daquela categoria que a loja vende (até 10).
  const doCatalogo = (categoria, escolhidos) => {
    const porId = new Map(itens.filter((i) => i?.category === categoria && Number(i.npcPrice) > 0).map((i) => [Number(i.id), i]));
    const todos = new Map(itens.map((i) => [Number(i.id), i]));
    const lista = [...escolhidos.map((id) => todos.get(Number(id))).filter(Boolean), ...[...porId.values()].filter((i) => !escolhidos.includes(Number(i.id)))];
    return lista.slice(0, 10).map((i) => ({ id: Number(i.id), nome: i.name ?? i.nome ?? `#${i.id}`, qtd: qtdItem(i.id), marcado: escolhidos.includes(Number(i.id)) }));
  };
  const ballIds = (a.ballIds ?? []).map(Number);
  const reviveIds = (a.reviveIds ?? []).map(Number);
  const potionIds = (a.potionIds ?? []).map(Number);
  return {
    vip,
    bola: { modo: !vip.ativo ? 'desligada' : ateCaptura ? 'ateCapturar' : semParar ? 'semParar' : 'desligada', salvaSemVip: !vip.ativo && (ateCaptura || semParar) },
    bolas: catalogoBolas.map((b) => ({ id: Number(b.id), nome: b.nome ?? b.name ?? `#${b.id}`, eficiencia: Number(b.catchRate) || null, qtd: qtdBola(b.id), marcado: ballIds.includes(Number(b.id)) })),
    pocao: { ligada: !!a.autoPotion, limiarPct: limiarPct(a.hpLimiar), itens: doCatalogo('heal', potionIds) },
    revive: { ligado: !!a.autoRevive, itens: doCatalogo('revive', reviveIds) },
    voltarHunt: !!a.autoVoltarHunt,
  };
}

/**
 * "Aplicar em todas as contas" (1.2): o pedido para copiar as automações de uma conta para outra.
 * Leva os interruptores, o limiar e as listas (só os itens que a outra conta conhece). A fila do PvP fica
 * como está em cada conta. Sem VIP na outra conta, a bola automática vai desligada (o jogo não deixa ligar).
 */
export function pedidoParaCopiar(origem = {}, { vipDestino = false, validos = {} } = {}) {
  const p = {};
  for (const k of ['autoRevive', 'autoPotion', 'autoVoltarHunt']) if (typeof origem[k] === 'boolean') p[k] = origem[k];
  for (const k of ['autoBall', 'autoBallSemParar', 'autoBallAteCapturar']) if (typeof origem[k] === 'boolean') p[k] = vipDestino ? origem[k] : false;
  const lim = Number(origem.hpLimiar);
  if (Number.isFinite(lim)) { const pct = Math.min(100, Math.max(10, Math.round(lim * 10) * 10)); p.hpLimiar = pct / 100; }
  const filtrar = (lista, conj) => (Array.isArray(lista) ? lista.map(Number).filter((id) => Number.isInteger(id) && id > 0 && (!conj || conj.has(id))).slice(0, 20) : null);
  const b = filtrar(origem.ballIds, validos.bolas); if (b) p.ballIds = b;
  const r = filtrar(origem.reviveIds, validos.revives); if (r) p.reviveIds = r;
  const po = filtrar(origem.potionIds, validos.pocoes); if (po) p.potionIds = po;
  return p;
}
