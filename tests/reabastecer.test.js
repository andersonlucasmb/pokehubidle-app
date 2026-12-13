import assert from 'node:assert/strict';
import { test } from 'node:test';
import { normalizarConfig, planejar, precoDe } from '../nucleo/reabastecer.js';

const catalogos = {
  catalogoBolas: [{ id: 4, nome: 'Ultra Ball', priceGold: 130, compravel: true }, { id: 5, nome: 'Beast Ball', priceGold: null, compravel: false }],
  itens: { itensDoJogo: [{ id: 200, name: 'Small Potion', category: 'heal', npcPrice: 50 }] },
};
const config = normalizarConfig({
  ativo: true, ouroMaxPorDia: 1_000_000, reservaOuro: 100_000,
  regras: [
    { kind: 'item', id: 200, nome: 'Small Potion', ligado: true, abaixoDe: 3000, comprar: 5000 },
    { kind: 'ball', id: 4, nome: 'Ultra Ball', ligado: true, abaixoDe: 1000, comprar: 2000 },
  ],
});

test('compra só o que está abaixo do limite, no formato da tela oficial', () => {
  const conta = { gold: 10_000_000, items: { 200: 2999 }, balls: { 4: 5000 } };
  const { compras } = planejar({ config, conta, catalogos });
  assert.equal(compras.length, 1);
  assert.deepEqual(compras[0].msg, { t: 'shop.buy', kind: 'item', id: 200, qty: 5000 });
  assert.equal(compras[0].custo, 250_000);
});

test('respeita a reserva de ouro e o limite do dia', () => {
  const conta = { gold: 150_000, items: { 200: 0 }, balls: { 4: 0 } };
  let r = planejar({ config, conta, catalogos });
  assert.equal(r.compras[0].qtd, 1000, 'só o que cabe acima da reserva: 50.000 / 50');
  assert.match(r.avisos.join(), /reserva/);
  r = planejar({ config, conta: { ...conta, gold: 1e9 }, catalogos, gastoHoje: 990_000 });
  assert.equal(r.compras[0].qtd, 200, '10.000 que faltam no dia / 50');
  assert.match(r.avisos.join(), /limite de ouro do dia/);
});

test('não compra desligado, com compra pendente, sem preço ou acima de 9.999', () => {
  const conta = { gold: 1e9, items: { 200: 0 }, balls: { 4: 0 } };
  assert.equal(planejar({ config: { ...config, ativo: false }, conta, catalogos }).compras.length, 0);
  assert.equal(planejar({ config, conta, catalogos, pendentes: new Map([['item:200', {}], ['ball:4', {}]]) }).compras.length, 0);
  assert.equal(precoDe({ kind: 'ball', id: 5 }, catalogos), null, 'Beast Ball não é vendida por ouro');
  assert.equal(normalizarConfig({ regras: [{ kind: 'item', id: 200, comprar: 50000 }] }).regras[0].comprar, 9999);
  assert.equal(normalizarConfig({ regras: [{ kind: 'gema', id: 1 }] }).regras.length, 0, 'só loja de ouro');
});

test('reabastecer por conta: lista de contas normalizada (até 4, sem repetir); sem lista = configuração antiga', async () => {
  const { normalizarConfig } = await import('../nucleo/reabastecer.js');
  assert.deepEqual(normalizarConfig({ contas: ['A', 'B', 'A', '', 5, 'C', 'D', 'E'] }).contas, ['A', 'B', 'C', 'D']);
  assert.equal(normalizarConfig({ ativo: true }).contas, null);
});
