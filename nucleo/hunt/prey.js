// Prey: as cartelas do dia (até 2) dão um bônus só para a espécie escolhida em cada uma, até a virada das
// 18:00 de Brasília. As cartelas vêm no estado da conta (automation.prey) e quem diz quais valem hoje é a
// função do próprio jogo (shared/prey.mjs: efeitosDoPrey). Os multiplicadores abaixo são os mesmos do jogo.
//  - captura: chance de captura daquela espécie ×(1 + valor%)  (2% a 10%; não vale no Safari)
//  - dano:    seu dano nela ×(1 + valor%)                       (10% a 50%)
//  - defesa:  o dano dela em você ×(1 − valor%)                 (10% a 50%)
//  - spawn:   +valor selvagens dela em cada onda (1 a 5). O "Onde caçar?" soma esses selvagens à onda da hunt
//             (a espécie pesa mais no XP e no ouro por abate, e a parada entre ondas se divide por mais
//             selvagens; ver simularHunt). O ritmo medido da hunt de agora já inclui o efeito.

export const BONUS_PREY = ['dano', 'defesa', 'captura', 'spawn'];
const MAX_EXTRAS = 5;

const valido = (e) => e && BONUS_PREY.includes(e.bonus) && Number.isSafeInteger(Number(e.pk)) && Number(e.valor) > 0;

/** Efeitos de hoje da conta (lista vazia se o jogo não mandou o módulo, a conta não tem Prey ou algo falhou). */
export function efeitosDoPreyDaConta(conta, modPrey, chaveDoDia, agora = Date.now()) {
  if (typeof modPrey?.efeitosDoPrey !== 'function' || typeof chaveDoDia !== 'function' || !conta?.automation?.prey) return [];
  try {
    const dia = chaveDoDia(agora);
    if (!dia) return [];
    const lista = modPrey.efeitosDoPrey(conta.automation, dia);
    return Array.isArray(lista) ? lista.filter(valido).map((e) => ({ cartela: e.cartela, pk: idAtual(e.pk), bonus: e.bonus, est: Number(e.est) || null, valor: Number(e.valor) })) : [];
  } catch {
    return [];
  }
}

// O jogo guarda a cartela com o número atual da espécie; números antigos de Hoenn (13000–13999) viram o atual.
export const idAtual = (id) => { const n = Number(id); return n >= 13000 && n < 14000 ? n - 13000 : n; };
const produto = (efeitos, bonus, id, f) => (efeitos ?? []).reduce((m, e) => (e.bonus === bonus && e.pk === idAtual(id) ? m * f(e.valor) : m), 1);
export const multCapturaPrey = (efeitos, id) => produto(efeitos, 'captura', id, (v) => 1 + v / 100);
export const multDanoPrey = (efeitos, id) => produto(efeitos, 'dano', id, (v) => 1 + v / 100);
export const multDefesaPrey = (efeitos, id) => produto(efeitos, 'defesa', id, (v) => Math.max(0, 1 - v / 100));
export function extrasDeSpawnPrey(efeitos, id) {
  const n = (efeitos ?? []).reduce((s, e) => (e.bonus === 'spawn' && e.pk === idAtual(id) ? s + e.valor : s), 0);
  return Math.min(MAX_EXTRAS, n);
}

const TEXTO = {
  captura: (v) => `+${v}% de captura`,
  dano: (v) => `+${v}% de dano nele`,
  defesa: (v) => `${v}% menos dano dele`,
  spawn: (v) => `+${v} por onda`,
};
/** Para a tela: [{ pokeId, nome, bonus, est, valor, texto }]. */
export function resumoDoPrey(efeitos, especies) {
  return (efeitos ?? []).map((e) => ({
    pokeId: e.pk, nome: especies?.get?.(e.pk)?.name ?? `#${e.pk}`, bonus: e.bonus, est: e.est, valor: e.valor, texto: TEXTO[e.bonus]?.(e.valor) ?? '',
  }));
}
