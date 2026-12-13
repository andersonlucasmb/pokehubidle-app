import test from 'node:test';
import assert from 'node:assert/strict';
import { ehHuntOutland, infoOutland, rarosPorHora, TIERS_PADRAO } from '../nucleo/hunt/outland.js';

test('Outland: a escada do jogo (40 degraus, ×1 no nível 150 a ×20 no 65.000)', () => {
  assert.equal(TIERS_PADRAO.length, 40);
  assert.deepEqual([TIERS_PADRAO[0].nivel, TIERS_PADRAO[0].mult, TIERS_PADRAO[39].nivel, TIERS_PADRAO[39].mult], [150, 1, 65_000, 20]);
});

test('Outland: a escolhida, a máxima pelo nível e a próxima', () => {
  const i = infoOutland({ conta: { level: 992, outlandTier: 102 }, agora: 0 });
  assert.equal(i.escolhido.rotulo, 'Outland 2');
  assert.equal(i.maximo.rotulo, 'Outland 3');
  assert.equal(i.proximo.nivel, 1000);
  assert.equal(i.podeSubir, true);
  assert.ok(Math.abs(i.chances.bossToken - 0.00011) < 1e-12);
  // escolhida acima do nível: o jogo desce para a melhor que alcança
  assert.equal(infoOutland({ conta: { level: 992, outlandTier: 110 }, agora: 0 }).escolhido.rotulo, 'Outland 3');
  // degrau antigo 2 (nível 1.000) com nível 5.000: vira a Outland do mesmo nível
  assert.equal(infoOutland({ conta: { level: 5000, outlandTier: 2 }, agora: 0 }).escolhido.nivel, 1000);
  // sem escolha: a máxima
  assert.equal(infoOutland({ conta: { level: 65_000 }, agora: 0 }).escolhido.mult, 20);
});

test('Outland: Loot Boost multiplica por cima, e as chances do welcome valem', () => {
  const cat = { tiposBoost: [{ chave: 'loot', nome: 'Loot Boost', mult: 2 }], outland: { chanceBossToken: 0.0002, fragChave: 0.00001 } };
  const i = infoOutland({ conta: { level: 150, loja: { boosts: { loot: 5000 } } }, cat, agora: 1000 });
  assert.equal(i.loot.mult, 2);
  assert.ok(Math.abs(i.chances.bossToken - 0.0004) < 1e-12);
  assert.ok(Math.abs(i.chances.fragChave - 0.00002) < 1e-12);
  assert.equal(infoOutland({ conta: { level: 150, loja: { boosts: { loot: 500 } } }, cat, agora: 1000 }).loot, null, 'boost vencido');
  const r = rarosPorHora(1000, i);
  assert.ok(Math.abs(r.bossH - 0.4) < 1e-9);
});

test('Outland: reconhece a hunt pela área ou pelos selvagens', () => {
  assert.equal(ehHuntOutland({ area: 'outland' }), true);
  assert.equal(ehHuntOutland({ regiao: 'kanto', especies: [{ pokeId: 2001 }] }, (id) => id >= 2001 && id <= 2059), true);
  assert.equal(ehHuntOutland({ regiao: 'kanto', especies: [{ pokeId: 1 }] }, (id) => id >= 2001 && id <= 2059), false);
});
