import test from 'node:test';
import assert from 'node:assert/strict';
import { contarEvento, gastoNaJanela, metricasNovas } from '../nucleo/metricas.js';
import { inventario } from '../nucleo/conta-extras.js';
import { iconesDeItens, caminhoIconeRel } from '../nucleo/icones-itens.js';

const MIN = 60_000;
const T0 = 1_800_000_000_000;

test('Estoque: trocar de poção não derruba a duração (a que acabou sai da conta)', () => {
  const m = metricasNovas(T0);
  // 50 min de Small Potion (10.000/h) até acabar, depois 10 min de Golden Potion (240/h).
  for (let i = 0; i < 50 * 166; i++) contarEvento(m, { k: 'cura', itemId: 200 }, T0 + Math.floor(i / 166) * MIN);
  for (let i = 0; i < 40; i++) contarEvento(m, { k: 'cura', itemId: 70070 }, T0 + (50 + Math.floor(i / 4)) * MIN);
  const agora = T0 + 60 * MIN;
  const conta = { items: { 70070: 8557 }, automation: { potionIds: [200, 70070], autoPotion: true } };
  const inv = inventario(conta, { itens: [{ id: 70070, name: 'Golden Potion', category: 'heal' }, { id: 200, name: 'Small Potion', category: 'heal', healAmount: 60 }] }, m, 5, agora);
  const p = inv.resumo.pocoes;
  assert.equal(p.qtd, 8557, 'só a Golden, que ainda tem');
  assert.ok(p.gastoH > 200 && p.gastoH < 300, `gasto de agora da Golden: ${p.gastoH}`);
  assert.ok(p.horasRestantes > 25 && p.horasRestantes < 45, `dura ~35 h, não 48 min: ${p.horasRestantes}`);
  // a tabela por item mostra a Small sem gasto (acabou) e a Golden no ritmo dela
  const small = inv.pocoes.find((x) => x.id === 200);
  assert.equal(small.qtd, 0);
});

test('Estoque: bolas duram pelo estoque das marcadas e pelos arremessos de agora (qualquer tipo)', () => {
  const m = metricasNovas(T0);
  for (let i = 0; i < 480; i++) contarEvento(m, { k: 'bola', ballId: 4 }, T0 + Math.floor(i / 8) * MIN); // 480/h
  const agora = T0 + 60 * MIN;
  const conta = { balls: { 4: 0, 5: 1075 }, automation: { ballIds: [4, 5] } };
  const inv = inventario(conta, { catalogoBolas: [{ id: 4, nome: 'Ultra Ball' }, { id: 5, nome: 'Beast Ball' }] }, m, 5, agora);
  const b = inv.resumo.bolas;
  assert.equal(b.qtd, 1075, 'a Ultra acabou: só a Beast conta');
  assert.ok(Math.abs(b.gastoH - 480) < 20, `arremessos/h: ${b.gastoH}`);
  assert.ok(Math.abs(b.horasRestantes - 1075 / 480) < 0.1);
});

test('Estoque: janela de 60 min esquece o que é mais velho; métrica antiga usa a média da sessão', () => {
  const m = metricasNovas(T0);
  contarEvento(m, { k: 'cura', itemId: 200 }, T0);
  contarEvento(m, { k: 'cura', itemId: 200 }, T0 + 90 * MIN);
  assert.equal(Object.keys(m.janela).length, 1, 'o minuto de 90 min atrás saiu');
  assert.ok(gastoNaJanela(m, 'p', T0 + 90 * MIN, 2).total > 0);
  const antiga = { ...metricasNovas(T0), pocoes: { 200: 1000 } };
  delete antiga.janela;
  const inv = inventario({ items: { 200: 500 } }, { itens: [{ id: 200, name: 'Small Potion', category: 'heal' }] }, antiga, 2, T0);
  assert.equal(inv.resumo.pocoes.gastoH, 500, 'sem janela: 1.000 em 2 h');
});

test('Ícones de item: na ordem do jogo, com os fixos e os TM', () => {
  const ic = iconesDeItens({
    iconesJson: { 200: 'site/assets/markitems/small_potion.png' },
    itensJson: { items: [{ id: 7, icon: 'water_gem.png' }, { id: 9, name: 'Fire-Type TM Disk' }] },
    itensNossos: [{ id: 70091, icon: '/img/itens/ovo-p2.png' }, { id: 70017, icon: 'fragmento.png' }],
  });
  assert.equal(ic[200], 'site/assets/markitems/small_potion.png');
  assert.equal(ic[7], 'site/assets/items/water_gem.png');
  assert.equal(ic[9], '/img/itens/zmove/fire.png');
  assert.equal(ic[70091], '/img/itens/ovo-p2.png');
  assert.equal(ic[70017], 'site/assets/items/fragmento.png');
  assert.equal(ic[70070], '/img/itens/golden-potion.png', 'Golden Potion: fixo do cliente');
  assert.equal(caminhoIconeRel('/img/x.png'), 'site/img/x.png');
});

test('Nomes dos itens: catálogo do site primeiro, itens do PokeIdle (70000+) pelo welcome', async () => {
  const { nomesDeItens } = await import('../nucleo/icones-itens.js');
  const nomes = nomesDeItens({
    itensDoJogo: [{ id: 1, name: 'Air Tank' }, { id: 70070, name: 'Golden Potion' }],
    itensNossos: [{ id: 70011, name: 'Key Fragment' }, { id: 70070, name: 'Outro nome' }, { id: 70012, name: '  ' }],
    itensCompraveis: [{ itemId: 70091, nome: 'Mystery Egg P2' }],
  });
  assert.equal(nomes.get(1), 'Air Tank');
  assert.equal(nomes.get(70011), 'Key Fragment', 'antes aparecia "Item 70011" no mercado');
  assert.equal(nomes.get(70070), 'Golden Potion', 'o do site vence');
  assert.equal(nomes.get(70091), 'Mystery Egg P2');
  assert.equal(nomes.has(70012), false, 'nome vazio não entra');
  assert.equal(nomesDeItens(undefined).size, 0);
});
