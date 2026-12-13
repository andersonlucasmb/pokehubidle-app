import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nomeBaseOutland, nomesParaIcones, quadroDoRetrato } from '../nucleo/icones.js';

test('nome -> ícone: looktype antigo cai para 60000+número; forma especial sem ícone não quebra', () => {
  const slots = { 60006: [9, 0], 60290: [3, 18], 60292: [5, 18] };
  const especies = new Map([
    [6, { pokeId: 6, name: 'Charizard', looktype: 67 }], // catálogo bruto com o looktype antigo
    [290, { pokeId: 290, name: 'Nincada', looktype: 60290 }],
    [292, { pokeId: 292, name: 'Shedinja', looktype: 60292 }],
    [2002, { pokeId: 2002, name: 'Tribal Feraligatr', looktype: 329 }], // forma especial: fora da folha
    [9999, { pokeId: 9999, name: 'Nincada', looktype: 1 }], // repetido sem arte não tira o bom
  ]);
  const n = nomesParaIcones(especies, slots);
  assert.equal(n.charizard, 60006);
  assert.equal(n.nincada, 60290);
  assert.equal(n.shedinja, 60292);
  assert.ok(!slots[n['tribal feraligatr']]); // fica um número qualquer, mas a tela não acha ícone e não mostra nada
  assert.deepEqual(nomesParaIcones(undefined, slots), {});
});

test('Ícones: variante da Outland usa o desenho da espécie base (como o jogo)', () => {
  const especies = new Map([
    [34, { pokeId: 34, name: 'Nidoking', looktype: 60034 }],
    [2006, { pokeId: 2006, name: 'Brave Nidoking', looktype: 7777 }],
    [2010, { pokeId: 2010, name: 'Milch-Miltank', looktype: 7778 }],
    [241, { pokeId: 241, name: 'Miltank', looktype: 60241 }],
    [2011, { pokeId: 2011, name: 'Brave Desconhecido', looktype: 7779 }],
  ]);
  const n = nomesParaIcones(especies, { 60034: [0, 0], 60241: [1, 0] });
  assert.equal(n['brave nidoking'], 60034);
  assert.equal(n['milch-miltank'], 60241);
  assert.equal(n['brave desconhecido'], 7779, 'sem base conhecida: fica o próprio (vira retrato ou pokébola)');
  assert.equal(nomeBaseOutland('Furious Scyther'), 'Scyther');
  assert.equal(nomeBaseOutland('Charizard'), null);
});

test('Ícones: retrato de Mega pela folha de animação (quadro de frente, sem máscara)', () => {
  const manifest = {
    categories: { 'outfits/male/2052': { pages: [{ image: '/assets-packs/outfits/male/2052/folha-00.webp', width: 2046, height: 98 }] } },
    assets: {
      '/assets/outfits/male/2052/1_1_1_1.png': { frames: [{ page: 0, x: 2, y: 2, w: 64, h: 96 }] },
      '/assets/outfits/male/2052/2_1_1_3.png': { frames: [{ page: 0, x: 200, y: 2, w: 64, h: 96 }] },
      '/assets/outfits/male/2052/1_1_1_3_template.png': { frames: [{ page: 0, x: 900, y: 2, w: 64, h: 96 }] },
      '/assets/outfits/male/2052/1_1_1_3.png': { frames: [{ page: 0, x: 130, y: 2, w: 64, h: 96 }] },
    },
  };
  assert.deepEqual(quadroDoRetrato(manifest), { imagem: '/assets/asset-packs/outfits/male/2052/folha-00.webp', x: 130, y: 2, w: 64, h: 96 });
  assert.equal(quadroDoRetrato({ categories: { a: { pages: [{ image: '/assets-packs/../segredo.webp' }] } }, assets: { '1_1_1_3.png': { frames: [{ x: 0, y: 0, w: 1, h: 1 }] } } }), null, 'caminho estranho é recusado');
  assert.equal(quadroDoRetrato(null), null);
});
