import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AbatesParados, definirMeta, normalizarMetas, progressoDaMeta, proximaHunt, resgateNoSaldo, resumoDoBonusXp } from '../nucleo/painel-extras.js';

test('Bônus de XP: total em % e cada parte', () => {
  const r = resumoDoBonusXp({ treinador: 1.5 * 1.05 * 1.1 * 1.2, pokemon: 1.5, itens: [{ nome: 'VIP', mult: 1.5, quem: 'ambos' }, { nome: 'Evento', mult: 1.2, quem: 'treinador' }, { nome: 'nada', mult: 1 }] });
  assert.equal(r.treinador, 107.9);
  assert.equal(r.pokemon, 50);
  assert.deepEqual(r.itens.map((i) => [i.nome, i.pct]), [['VIP', 50], ['Evento', 20]]);
  assert.equal(resumoDoBonusXp(null), null);
});

test('Próxima hunt: a de menor nível acima do treinador', () => {
  const hunts = [{ slug: 'a', nome: 'A', nivel: 100 }, { slug: 'c', nome: 'C', nivel: 1300 }, { slug: 'b', nome: 'B', nivel: 1250 }];
  assert.deepEqual(proximaHunt(hunts, 1001), { slug: 'b', nome: 'B', nivel: 1250 });
  assert.equal(proximaHunt(hunts, 2000), null);
  assert.equal(proximaHunt(hunts, undefined), null);
});

test('Abates parados: conta os minutos sem abate só enquanto caça', () => {
  const p = new AbatesParados();
  assert.equal(p.ver('A', { cacando: true, abates: 10, agora: 0 }), 0);
  assert.equal(p.ver('A', { cacando: true, abates: 10, agora: 11 * 60_000 }), 11);
  assert.equal(p.ver('A', { cacando: true, abates: 11, agora: 12 * 60_000 }), 0, 'abate novo zera');
  assert.equal(p.ver('A', { cacando: false, abates: 11, agora: 40 * 60_000 }), 0, 'pausada não conta');
  assert.equal(p.ver('A', { cacando: true, abates: 11, agora: 41 * 60_000 }), 1, 'volta a contar do zero (desde que voltou a caçar)');
});

test('Resgate: o saldo caiu entre duas leituras próximas', () => {
  assert.deepEqual(resgateNoSaldo([0, 5000], [60_000, 3500]), { pts: 1500, em: 60_000 });
  assert.equal(resgateNoSaldo([0, 5000], [60_000, 4950]), null, 'queda pequena não é resgate');
  assert.equal(resgateNoSaldo([0, 5000], [3_600_000, 3500]), null, 'leituras muito distantes');
  assert.equal(resgateNoSaldo(undefined, [0, 1]), null);
  assert.equal(resgateNoSaldo([0, null], [1, 100]), null);
});

test('Metas por canal: só chaves válidas; vazio apaga; progresso e dias', () => {
  assert.deepEqual(normalizarMetas({ 'twitch:rodil': 20000, 'x:y': 5, 'kick:yetz': -1, lixo: 3 }), { 'twitch:rodil': 20000 });
  let m = definirMeta({}, 'Twitch:Rodil', 20000);
  assert.deepEqual(m, { 'twitch:rodil': 20000 });
  m = definirMeta(m, 'twitch:rodil', null);
  assert.deepEqual(m, {});
  assert.deepEqual(progressoDaMeta({ meta: 20000, saldo: 15000, porDia: 2500 }), { meta: 20000, saldo: 15000, falta: 5000, pct: 0.75, dias: 2 });
  assert.equal(progressoDaMeta({ meta: 1000, saldo: 1200, porDia: 0 }).falta, 0);
  assert.equal(progressoDaMeta({ meta: 1000, saldo: null }).falta, null);
  assert.equal(progressoDaMeta({ meta: 0, saldo: 1 }), null);
});
