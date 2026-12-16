// 1.5.1: semana e próximo título da Torre e o time da guerra (os prêmios vêm do módulo do jogo, não do repositório)
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { relogiosDaConta } from '../nucleo/relogios.js';
import { limparTorre, proximoMarcoDaTorre, relogioDaSemanaTorre, resumoDaGuerra } from '../nucleo/torre-guerra.js';

test('1.5.1: Torre com prêmio da posição e próximo título; guerra com o tamanho do time', () => {
  const agora = Date.UTC(2026, 11, 15, 12);
  const mod = { premioDaSemanaTorre: (p) => (p <= 10 ? { diamantes: 3 } : null), PREMIADOS_SEMANA_TORRE: 10, MARCOS_TORRE: { 20: { titulo: 'a' } }, NOMES_TITULO_TORRE: { a: 'A' } };
  const t = limparTorre({ info: { ligada: true, recordeSemana: { andar: 9, posicao: 2 }, fimDaSemana: agora + 60_000, marcos: [] } }, agora);
  assert.equal(relogioDaSemanaTorre(t, agora, mod).detalhe, 'prêmio na posição de agora: 3 diamantes');
  assert.equal(proximoMarcoDaTorre(t, mod).detalhe, 'andar 20: A');
  const g = resumoDaGuerra({ vagas: 64, maxTime: 15, registradas: [] }, 1, agora);
  const nomes = relogiosDaConta({}, { modTorre: mod, torre: t, guerra: g }, agora).map((r) => r.nome);
  assert.ok(nomes.includes('Torre: fecha o ranking da semana') && nomes.includes('Guerra: time da guild'));
});
