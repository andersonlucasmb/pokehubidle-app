import assert from 'node:assert/strict';
import { test } from 'node:test';
import { acharInicial, condicoesDoInicial, marcosDoInicial, situacaoDoInicial, temAo2 } from '../nucleo/inicial.js';
import { XP_SHARE_EQUIPE, equipeComXpShare } from '../nucleo/planejador.js';
import { anotarAtividade, naoVistosPorConta, nickDoAviso, normalizarAtividade, verConta } from '../nucleo/atividade.js';
import { ranquear } from '../nucleo/hunt/motor.js';

// Módulo do jogo de mentira, com a mesma forma do shared/habilidades-inicial.mjs.
const modIni = {
  MARCOS_INICIAL: [{ chave: 'aoe', abates: 150_000 }, { chave: 'zmove', abates: 300_000 }],
  AOE_INICIAL_MAX_ALVOS: 2,
  temAoeDoInicial: (pk) => !!pk?.starter && Number(pk.abatesInicial) >= 150_000,
};

test('Inicial: marcos do módulo do jogo (ou o padrão), quanto falta e quando chega', () => {
  assert.deepEqual(marcosDoInicial(null).map((m) => [m.chave, m.nome, m.abates]), [['aoe', 'Ao2', 150_000], ['zmove', 'TM', 300_000]]);
  assert.deepEqual(marcosDoInicial(modIni).map((m) => m.abates), [150_000, 300_000]);
  const conta = { activeId: 7, pokemons: [{ id: 1, nome: 'Pidgey' }, { id: 7, nome: 'Charmander', starter: true, abatesInicial: 90_000, looktype: 4 }] };
  assert.equal(acharInicial(conta).id, 7);
  const s = situacaoDoInicial(conta, modIni, 600);
  assert.equal(s.abates, 90_000);
  assert.equal(s.proximo.nome, 'Ao2');
  assert.equal(s.proximo.falta, 60_000);
  assert.equal(s.horas, 100, '60 mil abates a 600/h');
  assert.equal(s.fracao, 0.3);
  assert.equal(s.liberados, 0);
  const outroAtivo = situacaoDoInicial({ ...conta, activeId: 1 }, modIni, 600);
  assert.equal(outroAtivo.horas, null, 'só conta abate com o inicial caçando');
  assert.equal(situacaoDoInicial({ pokemons: [{ id: 1 }] }), null, 'sem inicial');
  const feito = situacaoDoInicial({ activeId: 7, pokemons: [{ id: 7, starter: true, abatesInicial: 310_000 }] }, modIni, 600);
  assert.equal(feito.proximo, null);
  assert.equal(feito.liberados, 2);
  assert.equal(feito.fracao, 1);
});

test('Inicial: Ao2 só no inicial com 150 mil abates; aviso uma vez por marco', () => {
  assert.equal(temAo2({ starter: true, abatesInicial: 150_000 }, modIni), true);
  assert.equal(temAo2({ starter: true, abatesInicial: 149_999 }, modIni), false);
  assert.equal(temAo2({ starter: false, abatesInicial: 999_999 }, modIni), false, 'não é o inicial');
  assert.equal(temAo2({ starter: true, abatesInicial: 150_000 }, null), true, 'sem o módulo, pelo padrão');
  const ini = situacaoDoInicial({ activeId: 7, pokemons: [{ id: 7, nome: 'Squirtle', starter: true, abatesInicial: 151_000 }] }, modIni);
  const c = condicoesDoInicial([{ nick: 'A', inicial: ini }, { nick: 'B', inicial: { ...ini, temCampo: false } }, { nick: 'C', inicial: null }]);
  assert.deepEqual(c.map((x) => [x.chave, x.ativo, x.rearmar, x.tipo, x.alvo]), [['inicial:A:aoe', true, false, 'inicial', 'A'], ['inicial:A:zmove', false, false, 'inicial', 'A']]);
  assert.match(c[0].titulo, /^A: o inicial liberou o Ao2$/);
});

test('XP Share da Equipe: 5% para até 4 da equipe, 10% com o Exp. Share, quem está na casa fica com a da casa', () => {
  const conta = {
    activeId: 1,
    xpShare: { casaId: 9, slots: [{ id: 4 }, { id: null }] },
    pokemons: [
      { id: 1, slot: 0, nome: 'Ativo', level: 100 },
      { id: 2, slot: 1, nome: 'Pidgey', level: 40, heldItemId: null },
      { id: 3, slot: 2, nome: 'Oddish', level: 33, heldItemId: 70050 },
      { id: 4, slot: 3, nome: 'Rattata', level: 61 },
      { id: 5, nome: 'Na bolsa', level: 10 },
      { id: 6, slot: 4, nome: 'Quinto', level: 5 },
    ],
  };
  const eq = equipeComXpShare(conta, { XP_SHARE_HELD_ID: 70050, XP_SHARE_HELD_PCT: 0.05 });
  assert.deepEqual(eq.map((m) => [m.nome, m.fatia, m.item, m.naCasa]), [['Pidgey', 0.05, false, false], ['Oddish', 0.1, true, false], ['Rattata', null, false, true], ['Quinto', 0.05, false, false]]);
  assert.equal(XP_SHARE_EQUIPE, 0.05);
  assert.equal(equipeComXpShare({ pokemons: [] }).length, 0);
});

test('Avisos por conta: de quem é o aviso, quantos novos e zera ao ver a conta', () => {
  const nicks = ['Ana', 'AnaBeatriz'];
  assert.equal(nickDoAviso({ titulo: 'AnaBeatriz: voto liberado' }, nicks), 'AnaBeatriz', 'o nick mais comprido primeiro');
  assert.equal(nickDoAviso({ titulo: 'Ana: caiu' }, nicks), 'Ana');
  assert.equal(nickDoAviso({ titulo: 'Kick desconectada', alvo: 'Ana' }, nicks), 'Ana', 'pelo alvo');
  assert.equal(nickDoAviso({ titulo: 'Passe de Batalha: última chamada' }, nicks), null, 'aviso do hub inteiro');
  let at = normalizarAtividade({ lista: [], vistoEm: 0 });
  at = anotarAtividade(at, { titulo: 'Ana: 1', nick: 'Ana' }, 1000);
  at = anotarAtividade(at, { titulo: 'Ana: 2', nick: 'Ana' }, 2000);
  at = anotarAtividade(at, { titulo: 'AnaBeatriz: 1', nick: 'AnaBeatriz' }, 3000);
  at = anotarAtividade(at, { titulo: 'Geral' }, 4000);
  assert.deepEqual(naoVistosPorConta(at), { Ana: 2, AnaBeatriz: 1 });
  at = verConta(at, 'Ana', 2500);
  assert.deepEqual(naoVistosPorConta(at), { AnaBeatriz: 1 });
  at = { ...at, vistoEm: 5000 };
  assert.deepEqual(naoVistosPorConta(at), {}, 'abrir a Atividade inteira zera todas');
  const gravado = normalizarAtividade(JSON.parse(JSON.stringify(verConta(at, 'AnaBeatriz', 6000))));
  assert.equal(gravado.vistoPorConta.AnaBeatriz, 6000, 'volta do disco');
  assert.equal(gravado.lista[0].nick, null);
  assert.equal(gravado.lista[1].nick, 'AnaBeatriz');
});

// Luta: mesma montagem do prey.test.js.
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
]);
const hunts = [
  { slug: 'chama', nome: 'Chama', nivel: 20, especies: [{ pokeId: 2, pontos: 10 }] },
  { slug: 'outland-chama', nome: 'Chama da Outland', nivel: 20, area: 'outland', especies: [{ pokeId: 2, pontos: 10 }] },
];
const consts = { tabelaTipos, ampliacaoHunt: 1.5, multHpSelvagem: 5, multDanoSelvagem: 1.8 };
const pokemon = { speciesId: 1, level: 50, stats: { hp: 120, atk: 70, def: 60, spAtk: 90, spDef: 60, speed: 70 }, ivs: { speed: 16 } };

test('Onde caçar com o Ao2: 2 alvos por golpe fora da Outland; na Outland, igual', async () => {
  const sem = await ranquear({ pokemon, especies, hunts, consts, mod });
  const com = await ranquear({ pokemon, especies, hunts, consts, mod, ao2: { alvos: 2, foraDe: new Set(['outland-chama']) } });
  const l = (r, slug) => r.linhas.find((x) => x.slug === slug);
  assert.ok(Math.abs(l(com, 'chama').abatesH - 2 * l(sem, 'chama').abatesH) < 1e-9, 'abates ×2');
  assert.ok(Math.abs(l(com, 'chama').xpH - 2 * l(sem, 'chama').xpH) < 1e-9, 'XP acompanha');
  assert.equal(l(com, 'chama').ao2, true);
  assert.equal(l(com, 'outland-chama').abatesH, l(sem, 'outland-chama').abatesH, 'Outland não tem o Ao2');
  assert.equal(l(com, 'outland-chama').ao2, false);
});
