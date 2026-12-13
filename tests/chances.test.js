import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chancesDaHunt, prepararCaptura } from '../nucleo/hunt/motor.js';

// capturaDegrau falso: fator 1 para todo mundo (a fórmula do jogo fica: base × catchRate × 1,4, entre piso e teto).
const mod = { capturaDegrau: { fatorDeCaptura: () => 1, capturaPeloDegrau: () => null, chavesEmHunt: () => new Set(), FATOR_CAPTURA_DO_DEGRAU: {} } };
const bolas = [{ id: 1, nome: 'Poke Ball', catchRate: 1, compravel: true }, { id: 4, nome: 'Ultra Ball', catchRate: 4, compravel: true }];
const especies = new Map([[1, { pokeId: 1, name: 'A' }], [2, { pokeId: 2, name: 'B' }]]);
const h = { slug: 'x', especies: [{ pokeId: 1, pontos: 3 }, { pokeId: 2, pontos: 1 }] };
const conta = (boosts = {}) => ({ balls: { 4: 10 }, automation: { ballIds: [4] }, loja: { boosts } });

test('Chances: captura e Shiny por arremesso na hunt, com e sem boosts', () => {
  const agora = 1000;
  const sem = prepararCaptura({ bolas, chanceShiny: 1 / 24000, shinyLooks: { 1: 1 }, conta: conta(), mod, agora });
  const r = chancesDaHunt({ h, especies, cap: sem, mod });
  assert.equal(sem.bola.nome, 'Ultra Ball');
  assert.ok(Math.abs(r.captura - 0.0075 * 4 * 1.4) < 1e-12, `${r.captura}`);
  assert.equal(r.linhas[0].nome, 'A');
  assert.equal(r.linhas[0].peso, 0.75);
  assert.equal(r.linhas[1].shiny, 0, 'B sem arte Shiny');
  assert.ok(Math.abs(r.shiny - 0.75 / 24000) < 1e-15);
  const com = prepararCaptura({ bolas, constantes: { tiposBoost: [{ chave: 'captura', mult: 2 }, { chave: 'shiny', mult: 2 }] }, chanceShiny: 1 / 24000, shinyLooks: { 1: 1 }, conta: conta({ captura: 5000, shiny: 5000 }), mod, agora, multExtraCaptura: 1.15, multExtraShiny: 1.15 });
  const r2 = chancesDaHunt({ h, especies, cap: com, mod });
  assert.ok(Math.abs(r2.captura - Math.min(0.1, 0.042 * 2.3)) < 1e-12, 'boost multiplica, até o teto de 10%');
  assert.ok(Math.abs(r2.capturaSemBoost - 0.042) < 1e-12);
  assert.ok(Math.abs(r2.shiny - (0.75 / 24000) * 2.3) < 1e-15);
  assert.equal(r2.linhas[0].noTeto, false);
});

test('Chances: a bola é a que o jogo arremessa (Ultra antes da Beast), não a melhor da bolsa', () => {
  const bolas2 = [...bolas, { id: 5, nome: 'Beast Ball', catchRate: 8, compravel: false }];
  const c = { balls: { 4: 100, 5: 100 }, automation: { ballIds: [4, 5] }, loja: {} };
  assert.equal(prepararCaptura({ bolas: bolas2, conta: c, mod }).bola.nome, 'Ultra Ball', 'primeira marcada com estoque');
  assert.equal(prepararCaptura({ bolas: bolas2, conta: { ...c, balls: { 4: 0, 5: 100 } }, mod }).bola.nome, 'Beast Ball', 'acabou a Ultra');
  const medida = prepararCaptura({ bolas: bolas2, conta: c, mod, bolaUsadaId: '5' });
  assert.equal(medida.bola.nome, 'Beast Ball');
  assert.equal(medida.bola.origem, 'usada');
});
