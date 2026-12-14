import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lerSaldo, pontosPorHora } from '../nucleo/pontos.js';

test('lê o saldo como a Twitch e a Kick mostram', () => {
  assert.equal(lerSaldo('12.840'), 12840);
  assert.equal(lerSaldo('12,840'), 12840);
  assert.equal(lerSaldo('1,2 mil'), 1200);
  assert.equal(lerSaldo('3.4K'), 3400);
  assert.equal(lerSaldo('850'), 850);
  assert.equal(lerSaldo(null), null);
  assert.equal(lerSaldo('sem número'), null);
});

test('pontos por hora somam só as subidas (resgate no meio não zera)', () => {
  const h = 3_600_000;
  const a = [
    { em: 0, saldo: 1000 },
    { em: h / 2, saldo: 1160 },
    { em: h / 2 + 1, saldo: 860 }, // resgatou 300
    { em: h, saldo: 1020 },
  ];
  assert.equal(pontosPorHora(a), 320);
  assert.equal(pontosPorHora([{ em: 0, saldo: 1 }]), null);
});
