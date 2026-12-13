import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Hub } from '../nucleo/hub.js';
import { normalizarPrefs } from '../nucleo/avisos.js';
import { normalizarConfig } from '../nucleo/reabastecer.js';

const falsa = (o) => ({ nick: o.nick, on() {}, enviar: () => true, resumo: () => ({ nick: o.nick }), parar() { this.parada = true; }, pausar() {}, iniciar() {} });

test('Multi-conta: 5ª conta é recusada sem derrubar as outras', () => {
  const hub = new Hub({ config: { guardiao: {} }, criarSessao: falsa });
  hub.carregar(['a', 'b', 'c', 'd'].map((nick) => ({ nick })));
  assert.throws(() => hub.adicionar({ nick: 'e' }), /Guardião/);
  assert.equal(hub.sessoes.size, 4);
  hub.adicionar({ nick: 'b' }); // re-login de uma das 4 continua valendo
  assert.deepEqual([...hub.sessoes.keys()], ['a', 'b', 'c', 'd']);
  assert.equal(hub.guardiao.conferirContas([{ nick: 'a' }, { nick: 'A' }]).ok, false, 'mesma conta com outra grafia');
});

test('Multi-conta: preferências e reabastecer aguentam dados velhos ou estranhos', () => {
  assert.equal(normalizarPrefs({}).contaPrincipal, null);
  assert.equal(normalizarPrefs({ contaPrincipal: 42 }).contaPrincipal, null);
  assert.equal(normalizarPrefs({ contaPrincipal: 'x'.repeat(80) }).contaPrincipal.length, 40);
  assert.equal(normalizarConfig({ ativo: true }).contas, null, 'config antiga: sem lista de contas');
  assert.deepEqual(normalizarConfig({ contas: ['a', 'a', 7, '', 'b', 'c', 'd', 'e'] }).contas, ['a', 'b', 'c', 'd']);
});

