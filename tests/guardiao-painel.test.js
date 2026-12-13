import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guardiao } from '../nucleo/guardiao.js';
import { Hub } from '../nucleo/hub.js';
import { esperaDeReconexao } from '../nucleo/protocolo.js';

test('Guardião: só passa comando da lista e no formato da tela', () => {
  const g = new Guardiao();
  assert.equal(g.avaliar('a', { t: 'hunt.select', slug: 'rota-1' }).ok, true);
  assert.equal(g.avaliar('a', { t: 'market.comprar', id: 1 }).ok, false, 'mercado fora da lista nesta fase');
  assert.equal(g.avaliar('a', { t: 'orbs.sacar' }).ok, false, 'saque de Gemas nunca automático');
  assert.equal(g.avaliar('a', { t: 'auto.set', autoBallSemParar: true }).ok, false, 'auto.set incompleto');
  assert.equal(g.avaliar('a', {
    t: 'auto.set', autoBallSemParar: true, autoBallAteCapturar: false, ballIds: [1], autoRevive: true, autoPotion: true,
  }).ok, true);
  assert.equal(g.avaliar('a', { t: 'shop.buy', kind: 'item', id: 5, qty: 10000 }).ok, false, 'lote acima de 9.999 (o máximo da tela)');
  assert.equal(g.avaliar('a', { t: 'shop.buy', kind: 'gema', id: 5, qty: 1 }).ok, false, 'só a loja de ouro (item e bola)');
});

test('Guardião: limite de comandos por minuto e Parar tudo', () => {
  let agora = 0;
  const g = new Guardiao({ comandosPorMinuto: 3, agora: () => agora });
  const cmd = { t: 'hunt.select', slug: 'rota-1' };
  assert.ok(g.avaliar('a', cmd).ok);
  assert.ok(g.avaliar('a', cmd).ok);
  assert.ok(g.avaliar('a', cmd).ok);
  assert.equal(g.avaliar('a', cmd).ok, false);
  agora = 61_000;
  assert.ok(g.avaliar('a', cmd).ok, 'depois de 1 minuto libera');
  g.pararTudo('teste');
  assert.equal(g.avaliar('a', cmd).ok, false);
  g.liberar();
  assert.ok(g.avaliar('a', cmd).ok);
});

test('Guardião: recusa a quinta conta e conta repetida', () => {
  const g = new Guardiao();
  const contas = (n) => Array.from({ length: n }, (_, i) => ({ nick: `c${i}` }));
  assert.ok(g.conferirContas(contas(4)).ok);
  assert.equal(g.conferirContas(contas(5)).ok, false);
  assert.equal(g.conferirContas([{ nick: 'A' }, { nick: 'a' }]).ok, false);
});

test('espera de reconexão segue a da tela', () => {
  assert.equal(esperaDeReconexao({ tentativa: 1, aleatorio: () => 0 }), 800);
  assert.equal(esperaDeReconexao({ tentativa: 1, aleatorio: () => 1 }), 2500);
  assert.equal(esperaDeReconexao({ tentativa: 1, codigo: 1012, aleatorio: () => 1 }), 15000);
  assert.equal(esperaDeReconexao({ tentativa: 2, aleatorio: () => 1 }), 2000);
  assert.equal(esperaDeReconexao({ tentativa: 10, aleatorio: () => 1 }), 30000);
});

test('Hub: comando passa pelo Guardião e quinta conta é recusada', () => {
  const enviados = [];
  const falsa = (o) => ({
    nick: o.nick, on() {}, enviar: (m) => { enviados.push(m); return true; }, resumo: () => ({ nick: o.nick }),
    parar() {}, pausar() {}, iniciar() {},
  });
  const hub = new Hub({ config: { guardiao: {} }, criarSessao: falsa });
  hub.carregar([{ nick: 'a' }]);
  assert.equal(hub.comando('a', { t: 'orbs.sacar' }).ok, false);
  assert.equal(hub.comando('a', { t: 'hunt.select', slug: 'x' }).ok, true);
  assert.equal(enviados.length, 1);
  const hub5 = new Hub({ config: { guardiao: {} }, criarSessao: falsa });
  assert.throws(() => hub5.carregar(Array.from({ length: 5 }, (_, i) => ({ nick: `c${i}` }))));
});

