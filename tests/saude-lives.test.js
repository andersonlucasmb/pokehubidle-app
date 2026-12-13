import assert from 'node:assert/strict';
import { test } from 'node:test';
import { precisaRecuperar, recuperacoesRecentes } from '../nucleo/saude-lives.js';
import { Vigia, condicoesDoHub } from '../nucleo/avisos.js';

const MIN = 60_000;
const base = { plataforma: 'twitch', canal: 'x', logado: true, desde: 0, ultimoGanhoEm: 0, ultimaRecuperacaoEm: 0 };

test('Twitch ganhando a cada 5 min: nunca recarrega', () => {
  for (let t = 0; t <= 120; t += 1) {
    const ultimo = Math.floor(t / 5) * 5;
    assert.equal(precisaRecuperar({ ...base, desde: 1, ultimoGanhoEm: ultimo * MIN || 1, agora: t * MIN }), null, `min ${t}`);
  }
});

test('Twitch parada: recarrega aos 16 min sem ponto, depois espera outro ciclo', () => {
  assert.equal(precisaRecuperar({ ...base, ultimoGanhoEm: 10 * MIN, agora: 25 * MIN }), null);
  const r = precisaRecuperar({ ...base, ultimoGanhoEm: 10 * MIN, agora: 26 * MIN });
  assert.deepEqual(r, { minutosSemPontos: 16 });
  // recarregou aos 26: só tenta de novo aos 42 se continuar sem ponto
  assert.equal(precisaRecuperar({ ...base, ultimoGanhoEm: 10 * MIN, ultimaRecuperacaoEm: 26 * MIN, agora: 41 * MIN }), null);
  assert.deepEqual(precisaRecuperar({ ...base, ultimoGanhoEm: 10 * MIN, ultimaRecuperacaoEm: 26 * MIN, agora: 42 * MIN }), { minutosSemPontos: 32 });
});

test('Kick tem mais folga (25 min); live recém-trocada conta do começo dela', () => {
  assert.equal(precisaRecuperar({ ...base, plataforma: 'kick', ultimoGanhoEm: 0, desde: 100 * MIN, agora: 120 * MIN }), null);
  assert.ok(precisaRecuperar({ ...base, plataforma: 'kick', desde: 100 * MIN, agora: 125 * MIN }));
});

test('não mexe: sem live, Assistir aberta, plataforma desconectada', () => {
  const parada = { ...base, ultimoGanhoEm: 1, agora: 60 * MIN };
  assert.ok(precisaRecuperar(parada));
  assert.equal(precisaRecuperar({ ...parada, canal: null }), null);
  assert.equal(precisaRecuperar({ ...parada, assistindo: true }), null);
  assert.equal(precisaRecuperar({ ...parada, logado: false }), null);
});

test('3 recargas em 2 h viram aviso; some quando as recargas envelhecem', () => {
  const agora = 10 * 3_600_000;
  assert.equal(recuperacoesRecentes([agora - 3 * 3_600_000, agora - 3600_000, agora - 60_000], agora).length, 2);
  const live = (n) => ({ plataforma: 'twitch', canal: 'x', escolha: { canal: 'auto' }, recuperacoes: n });
  const v = new Vigia();
  assert.equal(v.verificar(condicoesDoHub({ lives: [live(2)] }), 0).filter((a) => a.tipo === 'lives').length, 0);
  const a = v.verificar(condicoesDoHub({ lives: [live(3)] }), 1).filter((x) => x.tipo === 'lives');
  assert.equal(a.length, 1);
  assert.match(a[0].titulo, /parou de ganhar pontos/);
  assert.equal(v.verificar(condicoesDoHub({ lives: [live(3)] }), 2).filter((x) => x.tipo === 'lives').length, 0);
});
