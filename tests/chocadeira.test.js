import test from 'node:test';
import assert from 'node:assert/strict';
import { ChocadeiraAuto, estadoDaChocadeira, ovosNaBolsa } from '../nucleo/chocadeira-auto.js';
import { Guardiao } from '../nucleo/guardiao.js';

const conta = (items, chocadeira) => ({ items, chocadeira });

test('Chocadeira: livres, ovos na bolsa e prioridade (Shiny, P4, P3, P2)', () => {
  assert.deepEqual(estadoDaChocadeira({}).livres, [0], 'uma grátis');
  assert.deepEqual(estadoDaChocadeira(conta({}, { total: 3, ovos: [{ slot: 1, ovo: 'p3' }] })).livres, [0, 2]);
  assert.deepEqual(ovosNaBolsa(conta({ 70091: 1, 70092: 2, 70094: 1 })).map((o) => o.id), ['shiny', 'p3', 'p2']);
});

test('Chocadeira: coloca o melhor ovo na primeira livre e espera o jogo confirmar', () => {
  const c = new ChocadeiraAuto({ intervaloMs: 0 });
  let k = conta({ 70092: 2, 70091: 1 }, { total: 2, ovos: [] });
  const r = c.passo('A', k, { agora: 1000 });
  assert.deepEqual(r.enviar, { t: 'chocadeira.colocar', slot: 0, ovo: 'p3' });
  assert.equal(c.passo('A', k, { agora: 2000 }), null, 'esperando o jogo');
  k = conta({ 70092: 1, 70091: 1 }, { total: 2, ovos: [{ slot: 0, ovo: 'p3', inicio: 1, fim: 9 }] });
  assert.deepEqual(c.passo('A', k, { agora: 3000 }).enviar, { t: 'chocadeira.colocar', slot: 1, ovo: 'p3' });
  k = conta({ 70091: 1 }, { total: 2, ovos: [{ slot: 0, ovo: 'p3' }, { slot: 1, ovo: 'p3' }] });
  assert.equal(c.passo('A', k, { agora: 4000 }), null, 'sem chocadeira livre: espera (não compra)');
  assert.equal(c.passo('A', conta({ 70092: 1 }, {}), { agora: 5000, ligado: false }), null, 'desligado');
  assert.equal(new ChocadeiraAuto().passo('B', conta({}, {}), { agora: 1 }), null, 'sem ovo');
});

test('Chocadeira: 3 recusas seguidas param por 30 min', () => {
  const c = new ChocadeiraAuto({ intervaloMs: 0, esperaMs: 10 });
  const k = conta({ 70093: 1 }, { total: 1, ovos: [] });
  // o ovo nunca aparece na chocadeira: cada pedido expira e conta como recusa
  const r = [100, 200, 300, 400].map((t) => c.passo('A', k, { agora: t }));
  assert.ok(r[0].enviar && r[1].enviar && r[2].enviar);
  assert.ok(r[3].parou);
  const t = 400;
  assert.equal(c.passo('A', k, { agora: t + 1000 }), null);
  assert.ok(c.passo('A', k, { agora: t + 31 * 60_000 }).enviar);
});

test('Chocadeira: o Guardião só deixa colocar ovo (nada de comprar chocadeira ou lâmpada)', () => {
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const ok = (m) => g.avaliar('Conta', m).ok;
  assert.equal(ok({ t: 'chocadeira.colocar', slot: 0, ovo: 'p3' }), true);
  assert.equal(ok({ t: 'chocadeira.colocar', slot: 5, ovo: 'shiny' }), true);
  assert.equal(ok({ t: 'chocadeira.colocar', slot: 6, ovo: 'p3' }), false);
  assert.equal(ok({ t: 'chocadeira.colocar', slot: 0, ovo: 'p9' }), false);
  assert.equal(ok({ t: 'chocadeira.colocar', slot: 0, ovo: 'p3', luz: true }), false);
  assert.equal(ok({ t: 'chocadeira.acender', slot: 0 }), false);
  assert.equal(ok({ t: 'loja.comprar', id: 'chocadeira' }), false);
});
