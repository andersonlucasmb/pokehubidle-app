import assert from 'node:assert/strict';
import { test } from 'node:test';
import { curvaConfere, planejarNivel, xpParaNivel } from '../nucleo/planejador.js';

test('curva bate com os números reais do jogo (Charizard 750-753 e treinador 803-804)', () => {
  const reais = { 750: 6975212300, 751: 7003225000, 752: 7031312600, 753: 7059475200, 803: 8565440200, 804: 8597560400 };
  for (const [n, xp] of Object.entries(reais)) assert.equal(xpParaNivel(Number(n)), xp, `nível ${n}`);
  assert.equal(xpParaNivel(1), 0);
  assert.equal(xpParaNivel(2), 100);
  assert.ok(curvaConfere(803, 8565440200, 8597560400));
  assert.ok(!curvaConfere(803, 1, 2));
});

test('sem bônus acabando: tempo = falta / ritmo', () => {
  const agora = 1_000_000;
  const r = planejarNivel({ xpAtual: xpParaNivel(10), nivelAlvo: 11, xpH: 1000, agora });
  assert.equal(r.xpFalta, xpParaNivel(11) - xpParaNivel(10));
  assert.equal(r.horas, r.xpFalta / 1000);
  assert.equal(r.horasRitmoAtual, r.horas);
});

test('bônus que acaba no meio deixa o resto mais lento', () => {
  const agora = 0;
  // falta 3000 XP, ritmo 1000/h com bônus ×2 que acaba em 1 h: 1000 na 1ª hora, depois 500/h -> mais 4 h
  const xpAtual = xpParaNivel(20);
  const alvo = 21;
  const falta = xpParaNivel(21) - xpAtual;
  const r = planejarNivel({ xpAtual, nivelAlvo: alvo, xpH: falta / 3, bonus: [{ nome: 'Evento', mult: 2, ate: 3_600_000 }], agora });
  assert.ok(Math.abs(r.horas - 5) < 1e-9, `deu ${r.horas}`);
  assert.equal(r.horasRitmoAtual, 3);
  assert.equal(r.trechos.length, 1);
});

test('chega antes do bônus acabar: bônus não pesa', () => {
  const r = planejarNivel({ xpAtual: 0, nivelAlvo: 2, xpH: 1000, bonus: [{ nome: 'VIP', mult: 1.5, ate: 10 * 3_600_000 }], agora: 0 });
  assert.equal(r.horas, 0.1);
});

test('sem ritmo ou já no nível', () => {
  assert.equal(planejarNivel({ xpAtual: 0, nivelAlvo: 5, xpH: 0 }).horas, null);
  assert.equal(planejarNivel({ xpAtual: xpParaNivel(9), nivelAlvo: 5, xpH: 10 }).xpFalta, 0);
});
