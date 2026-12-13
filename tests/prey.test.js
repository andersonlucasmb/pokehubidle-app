import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chancesDaHunt, prepararCaptura, ranquear } from '../nucleo/hunt/motor.js';
import { efeitosDoPreyDaConta, extrasDeSpawnPrey, idAtual, multCapturaPrey, multDanoPrey, multDefesaPrey, resumoDoPrey } from '../nucleo/hunt/prey.js';

// Um módulo do jogo de mentira, com a mesma forma do shared/prey.mjs (o hub só chama efeitosDoPrey).
const modPrey = {
  efeitosDoPrey: (automation, dia) => (automation?.prey?.dia === dia ? automation.prey.cartelas.filter(Boolean).map((c, cartela) => ({ cartela, pk: c.pk, bonus: c.bonus, est: c.est, valor: { dano: 10, defesa: 10, captura: 2, spawn: 1 }[c.bonus] * c.est })) : []),
};
const chaveDoDia = () => '2026-12-06';
const contaCom = (...cartelas) => ({ automation: { prey: { dia: '2026-12-06', cartelas } } });

test('Prey: efeitos de hoje vêm do módulo do jogo; sem módulo, sem cartela ou com erro, lista vazia', () => {
  const ef = efeitosDoPreyDaConta(contaCom({ pk: 2, bonus: 'captura', est: 3 }), modPrey, chaveDoDia);
  assert.deepEqual(ef, [{ cartela: 0, pk: 2, bonus: 'captura', est: 3, valor: 6 }]);
  assert.deepEqual(efeitosDoPreyDaConta(contaCom({ pk: 2, bonus: 'captura', est: 3 }), null, chaveDoDia), [], 'jogo sem o módulo');
  assert.deepEqual(efeitosDoPreyDaConta({}, modPrey, chaveDoDia), [], 'conta sem Prey');
  assert.deepEqual(efeitosDoPreyDaConta(contaCom({ pk: 2, bonus: 'captura', est: 3 }), modPrey, () => '2026-12-07'), [], 'cartela de ontem não vale');
  assert.deepEqual(efeitosDoPreyDaConta(contaCom({}), { efeitosDoPrey: () => { throw new Error('x'); } }, chaveDoDia), [], 'erro no módulo não derruba');
  assert.deepEqual(efeitosDoPreyDaConta(contaCom({}), { efeitosDoPrey: () => [{ pk: 'abc', bonus: 'dano', valor: 10 }, { pk: 1, bonus: 'voar', valor: 10 }] }, chaveDoDia), [], 'efeito estranho é descartado');
});

test('Prey: multiplicadores iguais aos do jogo, só na espécie da cartela', () => {
  const ef = [
    { pk: 1, bonus: 'dano', valor: 30 }, { pk: 1, bonus: 'defesa', valor: 20 },
    { pk: 2, bonus: 'captura', valor: 10 }, { pk: 3, bonus: 'spawn', valor: 4 }, { pk: 3, bonus: 'spawn', valor: 3 },
  ];
  assert.equal(multDanoPrey(ef, 1), 1.3);
  assert.equal(multDanoPrey(ef, 2), 1);
  assert.equal(multDefesaPrey(ef, 1), 0.8);
  assert.equal(multCapturaPrey(ef, 2), 1.1);
  assert.equal(multCapturaPrey(ef, '2'), 1.1, 'id em texto');
  assert.equal(multCapturaPrey(ef, 1), 1);
  assert.equal(extrasDeSpawnPrey(ef, 3), 5, 'Spawn soma até 5');
  assert.equal(multCapturaPrey(null, 2), 1);
  assert.equal(idAtual(13290), 290, 'número antigo de Hoenn vira o atual');
  assert.equal(multCapturaPrey([{ pk: 290, bonus: 'captura', valor: 4 }], 13290), 1.04);
  assert.deepEqual(resumoDoPrey([{ pk: 2, bonus: 'captura', est: 5, valor: 10 }], new Map([[2, { name: 'B' }]])).map((x) => [x.nome, x.texto]), [['B', '+10% de captura']]);
});

// Captura: mesma montagem do chances.test.js (fator 1 para todos).
const modCap = { capturaDegrau: { fatorDeCaptura: () => 1, capturaPeloDegrau: () => null, chavesEmHunt: () => new Set(), FATOR_CAPTURA_DO_DEGRAU: {} } };
const bolas = [{ id: 4, nome: 'Ultra Ball', catchRate: 4, compravel: true }];
const especiesCap = new Map([[1, { pokeId: 1, name: 'A' }], [2, { pokeId: 2, name: 'B' }]]);
const h = { slug: 'x', especies: [{ pokeId: 1, pontos: 3 }, { pokeId: 2, pontos: 1 }] };
const contaCap = { balls: { 4: 10 }, automation: { ballIds: [4] }, loja: { boosts: {} } };

test('Prey de captura: só a espécie da cartela, por cima dos boosts, e o teto continua valendo; o "sem boost" fica sem ele', () => {
  const sem = prepararCaptura({ bolas, conta: contaCap, mod: modCap, agora: 1 });
  const com = prepararCaptura({ bolas, conta: contaCap, mod: modCap, agora: 1, prey: [{ pk: 2, bonus: 'captura', valor: 10 }] });
  const r0 = chancesDaHunt({ h, especies: especiesCap, cap: sem, mod: modCap });
  const r1 = chancesDaHunt({ h, especies: especiesCap, cap: com, mod: modCap });
  const [a0, b0] = r0.linhas;
  const [a1, b1] = r1.linhas;
  assert.equal(a1.captura, a0.captura, 'A não é a do Prey');
  assert.ok(Math.abs(b1.captura - b0.captura * 1.1) < 1e-12, 'B ×1,10');
  assert.equal(b1.capturaSemBoost, b0.capturaSemBoost, 'sem boost = sem Prey também');
  assert.equal(b1.preyCaptura, 1.1);
  const noTeto = prepararCaptura({ bolas, conta: contaCap, mod: modCap, agora: 1, multExtraCaptura: 3, prey: [{ pk: 2, bonus: 'captura', valor: 10 }] });
  assert.ok(chancesDaHunt({ h, especies: especiesCap, cap: noTeto, mod: modCap }).linhas[1].captura <= noTeto.teto + 1e-12, 'nunca passa do teto');
  assert.equal(prepararCaptura({ bolas, conta: contaCap, mod: modCap, agora: 1, prey: 'lixo' }).prey.length, 0, 'prey inválido vira lista vazia');
});

// Luta: mesma montagem do hunt.test.js.
const tabelaTipos = { WATER: { FIRE: 2, GRASS: 0.5 }, FIRE: { GRASS: 2, WATER: 0.5 }, NORMAL: {} };
const mod = {
  cooldown: { cooldownGolpeComSpeed: (ms) => ms },
  recompensa: { xpPorDerrota: (hh, n) => Math.floor((6 * n * n) / 10) + 8, ouroPorDerrotaHunt: (hh, n) => 36 * n },
  tipos: { efetividade: (a, d1, d2, t) => (t[a]?.[d1] ?? 1) * (d2 ? (t[a]?.[d2] ?? 1) : 1) },
};
const especie = (pokeId, name, type1, golpes) => ({ pokeId, name, type1, baseHp: 50, baseAtk: 60, baseDef: 50, baseSpAtk: 60, baseSpDef: 50, baseSpeed: 60, attacks: golpes });
const especies = new Map([
  [1, especie(1, 'Peixe', 'WATER', [{ name: 'Jato', power: 60, type: 'WATER', category: 'SPECIAL', cooldownMs: 8000, learnLevel: 1 }])],
  [2, especie(2, 'Chama', 'FIRE', [{ name: 'Brasa', power: 40, type: 'FIRE', category: 'SPECIAL', cooldownMs: 6000, learnLevel: 1 }])],
  [3, especie(3, 'Folha', 'GRASS', [{ name: 'Folhada', power: 40, type: 'GRASS', category: 'SPECIAL', cooldownMs: 6000, learnLevel: 1 }])],
]);
const hunts = [
  { slug: 'chama', nome: 'Chama', nivel: 20, especies: [{ pokeId: 2, pontos: 10 }] },
  { slug: 'folha', nome: 'Folha', nivel: 60, especies: [{ pokeId: 3, pontos: 10 }] },
];
const consts = { tabelaTipos, ampliacaoHunt: 1.5, multHpSelvagem: 5, multDanoSelvagem: 1.8 };
const pokemon = { speciesId: 1, level: 50, stats: { hp: 120, atk: 70, def: 60, spAtk: 90, spDef: 60, speed: 70 }, ivs: { speed: 16 } };

test('Prey de dano e defesa: só na hunt da espécie da cartela', async () => {
  const base = await ranquear({ pokemon, especies, hunts, consts, mod, nivelTreinador: 100 });
  const com = await ranquear({ pokemon, especies, hunts, consts, mod, nivelTreinador: 100, prey: [{ pk: 3, bonus: 'dano', valor: 50 }, { pk: 3, bonus: 'defesa', valor: 50 }, { pk: 2, bonus: 'spawn', valor: 3 }] });
  const linha = (r, slug) => r.linhas.find((l) => l.slug === slug);
  assert.ok(linha(com, 'folha').lutaS < linha(base, 'folha').lutaS, 'dano a mais: luta mais curta');
  assert.ok(linha(com, 'folha').riscoPct <= linha(base, 'folha').riscoPct, 'defesa: não fica mais arriscado');
  assert.ok(Math.abs(linha(com, 'chama').lutaS - linha(base, 'chama').lutaS) < 0.05, 'Spawn quase não muda a luta (só a recarga que sobra na caminhada)');
  assert.ok(linha(com, 'chama').abatesH > linha(base, 'chama').abatesH, 'Spawn: mais selvagens por onda, mais abates/h');
  assert.deepEqual(linha(com, 'chama').prey.map((e) => [e.nome, e.bonus, e.valor]), [['Chama', 'spawn', 3]]);
  assert.deepEqual(linha(base, 'chama').prey, []);
  const lixo = await ranquear({ pokemon, especies, hunts, consts, mod, nivelTreinador: 100, prey: null });
  assert.equal(linha(lixo, 'folha').lutaS, linha(base, 'folha').lutaS, 'prey nulo = sem Prey');
});

// Hunt mista: a espécie da cartela de Spawn pesa mais na onda (o XP por abate puxa para ela).
const huntsMistas = [
  { slug: 'mista', nome: 'Mista', nivel: 30, especies: [{ pokeId: 2, pontos: 4 }, { pokeId: 3, pontos: 4 }] },
  { slug: 'outra', nome: 'Outra', nivel: 30, especies: [{ pokeId: 2, pontos: 8 }] },
];
const modPorEspecie = { ...mod, recompensa: { xpPorDerrota: (hh, n, esp) => (esp.pokeId === 3 ? 1000 : 100), ouroPorDerrotaHunt: () => 10 } };

test('Prey de Spawn: a espécie da cartela pesa mais na mistura e a hunt sobe no ranking', async () => {
  const base = await ranquear({ pokemon, especies, hunts: huntsMistas, consts, mod: modPorEspecie, nivelTreinador: 100 });
  const com = await ranquear({ pokemon, especies, hunts: huntsMistas, consts, mod: modPorEspecie, nivelTreinador: 100, prey: [{ pk: 3, bonus: 'spawn', valor: 4 }] });
  const linha = (r, slug) => r.linhas.find((l) => l.slug === slug);
  assert.equal(Math.round(linha(base, 'mista').xpAbate), 550, 'sem Prey: metade de cada');
  assert.equal(Math.round(linha(com, 'mista').xpAbate), 700, 'com +4 da Folha: 8 de 12 na onda');
  assert.ok(linha(com, 'mista').xpH > linha(base, 'mista').xpH, 'XP/h da hunt sobe (mesmo com a Folha mais demorada de matar)');
  assert.equal(linha(com, 'outra').xpH, linha(base, 'outra').xpH, 'hunt sem a espécie: igual');
  // Ritmo medido: já foi medido com a cartela valendo, não ganha a parada repartida de novo.
  const medido = { mista: 3 };
  const cm = await ranquear({ pokemon, especies, hunts: huntsMistas, consts, mod: modPorEspecie, nivelTreinador: 100, ritmoMedido: medido, prey: [{ pk: 3, bonus: 'spawn', valor: 4 }] });
  assert.equal(linha(cm, 'mista').sMapa, 3, 'medido: a caminhada fica a medida');
  assert.ok(linha(com, 'mista').sMapa < linha(base, 'mista').sMapa, 'sem medição: a parada entre ondas se divide por mais selvagens');
});
