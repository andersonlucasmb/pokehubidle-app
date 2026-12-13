import assert from 'node:assert/strict';
import { test } from 'node:test';
import { VoltaAposDesmaio } from '../nucleo/volta-hunt.js';

const naHunt = { huntSlug: 'breloom_hoenn', noCentro: false };
const noCentro = { huntSlug: null, noCentro: true };

test('Volta à hunt: espera o jogo, cura na Joy e volta para a mesma hunt', () => {
  const v = new VoltaAposDesmaio();
  v.anotarEstado('A', naHunt);
  v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, 0);
  assert.equal(v.passo('A', noCentro, { agora: 5_000 }), null, 'dá tempo ao automático do jogo');
  assert.deepEqual(v.passo('A', noCentro, { agora: 21_000 }).enviar, { t: 'centro.curar' });
  assert.equal(v.passo('A', noCentro, { agora: 22_000 }), null, 'espera o curado');
  v.anotarEvento('A', { k: 'curado' }, 23_000);
  assert.deepEqual(v.passo('A', noCentro, { agora: 23_500 }).enviar, { t: 'hunt.select', slug: 'breloom_hoenn' });
  assert.deepEqual(v.passo('A', naHunt, { agora: 26_000 }), { voltou: 'breloom_hoenn' });
  assert.equal(v.resumo('A').fase, 'nada');
});

test('Volta à hunt: se o jogo voltou sozinho, o hub não faz nada', () => {
  const v = new VoltaAposDesmaio();
  v.anotarEstado('A', naHunt);
  v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, 0);
  assert.equal(v.passo('A', naHunt, { agora: 10_000 }), null);
  assert.equal(v.passo('A', noCentro, { agora: 30_000 }), null, 'terminou');
});

test('Volta à hunt: não mexe quando você foi ao Centro por conta própria, nem desligado, nem com a tela do jogo aberta', () => {
  const v = new VoltaAposDesmaio();
  v.anotarEstado('A', naHunt);
  v.anotarEvento('A', { k: 'centro', motivo: 'desistencia' }, 0);
  assert.equal(v.passo('A', noCentro, { agora: 60_000 }), null);
  v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, 100_000);
  assert.equal(v.passo('A', noCentro, { agora: 200_000, ligado: false }), null);
  assert.equal(v.passo('A', noCentro, { agora: 200_000, podeAgir: false }), null);
  assert.equal(v.passo('A', { ...noCentro, safari: { dentro: true } }, { agora: 200_000 }), null);
});

test('Volta à hunt: para depois de 3 nocautes em 30 min (cada desmaio custa XP)', () => {
  const v = new VoltaAposDesmaio();
  v.anotarEstado('A', naHunt);
  let t = 0;
  for (let i = 0; i < 2; i++) {
    v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, t);
    assert.ok(v.passo('A', noCentro, { agora: t + 21_000 }).enviar);
    v.anotarEvento('A', { k: 'curado' }, t + 22_000);
    assert.ok(v.passo('A', noCentro, { agora: t + 22_500 }).enviar);
    v.passo('A', naHunt, { agora: t + 25_000 });
    v.anotarEstado('A', naHunt);
    t += 5 * 60_000;
  }
  v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, t);
  assert.match(v.passo('A', noCentro, { agora: t + 21_000 }).parou, /3 nocautes/);
  assert.equal(v.passo('A', noCentro, { agora: t + 60_000 }), null, 'parado até liberar');
  v.liberar('A');
  assert.equal(v.resumo('A').parado, null);
});

test('Volta à hunt: tenta de novo uma vez e desiste se o jogo não voltar', () => {
  const v = new VoltaAposDesmaio();
  v.anotarEstado('A', naHunt);
  v.anotarEvento('A', { k: 'centro', motivo: 'morte' }, 0);
  v.passo('A', noCentro, { agora: 21_000 });
  assert.ok(v.passo('A', noCentro, { agora: 30_000 }).enviar, 'sem "curado", segue depois de 8 s');
  assert.ok(v.passo('A', noCentro, { agora: 46_000 }).enviar.slug);
  assert.match(v.passo('A', noCentro, { agora: 62_000 }).parou, /não voltou/);
});

test('Guardião: curar no Centro só no formato do botão oficial', async () => {
  const { Guardiao } = await import('../nucleo/guardiao.js');
  const g = new Guardiao({ comandosPorMinuto: 100 });
  assert.equal(g.avaliar('a', { t: 'centro.curar' }).ok, true);
  assert.equal(g.avaliar('a', { t: 'centro.curar', pokemonId: 1 }).ok, false);
  assert.equal(g.avaliar('a', { t: 'centro.ir' }).ok, false, 'ir ao Centro continua fora');
});
