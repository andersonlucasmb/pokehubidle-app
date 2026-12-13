import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avisoDaCompra } from '../nucleo/compras.js';
import { TIPOS_AVISO, normalizarPrefs } from '../nucleo/avisos.js';

test('aviso das compras feitas pelo hub', () => {
  const base = { nick: 'Treinador', descricao: 'Ultra Ball', moeda: 'gold', valor: 120000, qtd: 100, tipo: 'lote' };
  assert.deepEqual(avisoDaCompra({ ...base, estado: 'comprada', qtdComprada: 100 }), { tipo: 'compra', titulo: 'Treinador: compra feita', texto: '100 × Ultra Ball por 120.000 de ouro.', alvo: 'hub' });
  assert.match(avisoDaCompra({ ...base, estado: 'parcial', qtdComprada: 40, valor: 48000, detalhe: 'o saldo acabou' }).texto, /40 de 100 × Ultra Ball por 48.000 de ouro: o saldo acabou/);
  assert.match(avisoDaCompra({ ...base, tipo: 'anuncio', descricao: 'Dragonite', moeda: 'orb', valor: 900, estado: 'comprada' }).texto, /Dragonite por 900 gemas/);
  assert.match(avisoDaCompra({ ...base, estado: 'perdeu' }).titulo, /perdida no sorteio/);
  assert.match(avisoDaCompra({ ...base, estado: 'codigo' }).texto, /código de duas etapas/);
  assert.equal(avisoDaCompra({ ...base, estado: 'enviada' }), null);
  assert.equal(avisoDaCompra({ ...base, estado: 'sorteio' }), null);
  assert.ok(TIPOS_AVISO.some(([t]) => t === 'compra'));
  assert.equal(normalizarPrefs({}).avisos.tipos.compra, true);
});
