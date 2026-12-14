import assert from 'node:assert/strict';
import { test } from 'node:test';
import { distribuirLives } from '../nucleo/lives-regras.js';

const l = (plataforma, escolha, canal = null) => ({ plataforma, escolha: { canal: escolha }, canal });
const ao = (...canais) => canais.map((canal) => ({ canal }));

test('automático não troca à toa quando a ordem da lista muda', () => {
  const lugares = [l('twitch', 'auto', 'b'), l('twitch', 'auto', 'a')];
  const r = distribuirLives(lugares, { twitch: ao('a', 'b', 'c'), kick: [] });
  assert.deepEqual(r.map((x) => x.destino), ['b', 'a']);
});

test('live que acaba é trocada sozinha; fixa fora do ar cede o lugar e volta depois', () => {
  const lugares = [l('twitch', 'rodil', 'rodil'), l('twitch', 'auto', 'kennzy')];
  let r = distribuirLives(lugares, { twitch: ao('kennzy', 'techzz'), kick: [] });
  assert.deepEqual(r.map((x) => x.destino), ['techzz', 'kennzy']);
  assert.equal(r[0].substituto, true);
  lugares[0].canal = 'techzz';
  r = distribuirLives(lugares, { twitch: ao('kennzy', 'techzz', 'rodil'), kick: [] });
  assert.deepEqual(r.map((x) => x.destino), ['rodil', 'kennzy']);
  assert.equal(r[0].substituto, false);
});

test('sem lista do jogo (conta desconectada) ninguém troca', () => {
  const lugares = [l('twitch', 'auto', 'yoda'), l('kick', 'surskity', 'surskity')];
  const r = distribuirLives(lugares, { twitch: [], kick: [] });
  assert.deepEqual(r.map((x) => x.destino), ['yoda', 'surskity']);
});

test('desligada fica desligada e duas lives nunca repetem o canal', () => {
  const lugares = [l('twitch', 'off', 'yoda'), l('twitch', 'auto'), l('twitch', 'auto')];
  const r = distribuirLives(lugares, { twitch: ao('yoda', 'brtt'), kick: [] });
  assert.deepEqual(r.map((x) => x.destino), [null, 'yoda', 'brtt']);
});

test('Kick automática como a Twitch', () => {
  const r = distribuirLives([l('twitch', 'auto'), l('kick', 'auto'), l('kick', 'auto')], { twitch: ao('rodil'), kick: ao('yetz', 'brtt') });
  assert.deepEqual(r.map((x) => x.destino), ['rodil', 'yetz', 'brtt']);
});

test('modo só manual ainda funciona quando pedido', () => {
  const r = distribuirLives([l('kick', 'auto'), l('kick', 'brtt')], { twitch: [], kick: ao('yoda', 'brtt') }, { soManual: new Set(['kick']) });
  assert.deepEqual(r.map((x) => x.destino), [null, 'brtt']);
});

test('sub: no automático, o canal onde você é sub vem primeiro', () => {
  const r = distribuirLives([l('twitch', 'auto'), l('twitch', 'auto')], { twitch: ao('a', 'b', 'c'), kick: [] }, { subs: { twitch: ['c'] } });
  assert.deepEqual(r.map((x) => x.destino), ['c', 'a']);
});

test('sub: live de sub que entra no ar toma o lugar de uma que não é sub (só uma troca)', () => {
  const lugares = [l('twitch', 'auto', 'a'), l('twitch', 'auto', 'b')];
  const r = distribuirLives(lugares, { twitch: ao('a', 'b', 's'), kick: [] }, { subs: { twitch: ['s'] } });
  assert.deepEqual(r.map((x) => x.destino), ['s', 'b']);
});

test('sub: live atual que é sub não é trocada', () => {
  const lugares = [l('twitch', 'auto', 's1'), l('twitch', 'auto', 'a')];
  const r = distribuirLives(lugares, { twitch: ao('a', 's1', 's2'), kick: [] }, { subs: { twitch: ['s1', 's2'] } });
  assert.deepEqual(r.map((x) => x.destino), ['s1', 's2']);
});

test('sub: live fixa nunca é trocada por sub', () => {
  const r = distribuirLives([l('twitch', 'a', 'a')], { twitch: ao('a', 's'), kick: [] }, { subs: { twitch: ['s'] } });
  assert.deepEqual(r.map((x) => x.destino), ['a']);
});

