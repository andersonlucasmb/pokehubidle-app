import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  avaliarAnuncios, avaliarPokemon, amostrasDaTabela, ganhoPorNiveis, liquidoDaVenda, lootDaSessao, nivelNoPvp,
  ofertasParaAviso, opcoesDeEvolucao, sugestoesDePreco, taxaDaVenda, valorDaBolsa, vereditoDe,
} from '../nucleo/avaliacao.js';

test('Taxa do mercado igual à do jogo (ouro 15%, gemas de item 15%, gemas de pokémon por faixa)', () => {
  assert.equal(taxaDaVenda(1000, 'gold'), 150);
  assert.equal(taxaDaVenda(1000, 'orb', 'item'), 150);
  assert.equal(taxaDaVenda(1000, 'orb', 'pokemon'), 115); // 500×13% + 500×10%
  assert.equal(taxaDaVenda(10_000, 'orb', 'pokemon'), 65 + 450 + 375); // 13% + 10% + 7,5%
  assert.equal(liquidoDaVenda(400, 'orb', 'pokemon'), 348);
  // Com o módulo do jogo carregado, vale o dele.
  const mod = { taxa: { taxaOrbDaVenda: () => 7, TAXA_GOLD: 0.1 } };
  assert.equal(taxaDaVenda(1000, 'orb', 'pokemon', mod), 7);
  assert.equal(taxaDaVenda(1000, 'gold', 'item', mod), 100);
});

test('Veredito: escala e teto BOM com poucas referências', () => {
  assert.equal(vereditoDe(0.5, 40).id, 'excepcional');
  assert.equal(vereditoDe(0.5, 20).id, 'otimo', 'EXCEPCIONAL pede 30 vendas');
  assert.equal(vereditoDe(0.8, 40).id, 'bom');
  assert.equal(vereditoDe(1.0, 40).id, 'justo');
  assert.equal(vereditoDe(1.3, 40).id, 'caro');
  const v = vereditoDe(0.4, 4);
  assert.equal(v.id, 'bom');
  assert.equal(v.poucas, true);
  assert.equal(v.pct, -60);
});

test('Anúncios de itens avaliados com lucro já sem a taxa', () => {
  const linhas = new Map([
    [1, { itemId: 1, minGold: 600, mediaGold: 1000, vendidosGold: 50, minOrb: 2, mediaOrb: 10, vendidosOrb: 50 }],
    [2, { itemId: 2, minGold: 950, mediaGold: 1000, vendidosGold: 50 }],
    [3, { itemId: 3, minGold: 300, mediaGold: 1000, vendidosGold: 2 }],
  ]);
  const a = avaliarAnuncios(linhas);
  assert.deepEqual(a.map((x) => [x.itemId, x.moeda]), [[1, 'gold']], 'piso de 2, acima de 85% e poucas vendas ficam fora');
  assert.equal(a[0].veredito.id, 'otimo');
  assert.equal(a[0].lucroUn, 850 - 600);
  assert.equal(ofertasParaAviso(a).length, 0, 'sem histórico de leituras, sem aviso');
  assert.deepEqual(sugestoesDePreco({ menor: 900, media: 1000 }), { rapido: 899, mercado: 1000, esperar: 1150 });
});

test('Valor da bolsa e do loot: NPC ou mercado, sem contar poções', () => {
  const catalogo = new Map([[10, { nome: 'Pele', npc: 100, categoria: 'loot' }], [11, { nome: 'Pedra', npc: 0, categoria: 'stone' }], [200, { nome: 'Small Potion', npc: 50, categoria: 'heal' }]]);
  const linhas = new Map([[10, { itemId: 10, minGold: 150, mediaGold: 200, vendidosGold: 30 }], [11, { itemId: 11, minGold: 9000, mediaGold: 10000, vendidosGold: 30, mediaOrb: 40, vendidosOrb: 10 }]]);
  const b = valorDaBolsa({ itens: { 10: 5, 11: 1, 200: 99 }, linhas, catalogo });
  assert.deepEqual(b.itens.map((x) => [x.nome, x.melhor, x.total]), [['Pedra', 'mercado', 8500], ['Pele', 'mercado', 850]]);
  assert.equal(b.itens[1].ganhoMercado, 70);
  assert.equal(b.totalGemas, 34);
  const l = lootDaSessao({ drops: { 10: 10 }, horas: 2, linhas, catalogo });
  assert.equal(l.totalH, 850);
});

test('Pokémon: valor pelas vendas parecidas, líquido e raridade', () => {
  const agora = Date.UTC(2026, 10, 27);
  const ficha = (n, sp = 290, shiny = false) => ({ speciesId: sp, shiny, level: 500, potencia: 2, nota: n });
  const linhas = [];
  for (let i = 0; i < 12; i++) linhas.push({ tipo: 'pokemon', ficha: ficha(3.5 + (i % 3) * 0.1), bruto: 1000 + i * 10, moeda: 'gold', em: agora - i * 3_600_000 });
  linhas.push({ tipo: 'pokemon', ficha: ficha(8), bruto: 90_000, moeda: 'gold', em: agora });
  linhas.push({ tipo: 'pokemon', ficha: ficha(3.6, 291), bruto: 5, moeda: 'gold', em: agora });
  linhas.push({ tipo: 'pokemon', ficha: ficha(3.6, 290, true), bruto: 5, moeda: 'gold', em: agora });
  linhas.push({ tipo: 'item', ficha: null, bruto: 5, moeda: 'gold', em: agora });
  const amostras = amostrasDaTabela(linhas, { speciesId: 290, shiny: false, notaDe: (f) => f.nota });
  assert.equal(amostras.length, 13, 'outra espécie, shiny e item ficam fora');
  const av = avaliarPokemon({ nota: 3.6, nivel: 500 }, amostras, { agora });
  assert.ok(av.gold.valor >= 1000 && av.gold.valor <= 1110, `valor ${av.gold.valor}`);
  assert.equal(av.gold.liquido, av.gold.valor - Math.ceil(av.gold.valor * 0.15));
  assert.equal(av.gold.poucas, false);
  assert.equal(av.orb, null);
  assert.ok(av.raridade.topPct > 1 && av.raridade.topPct < 100);
  const forte = avaliarPokemon({ nota: 8, nivel: 500 }, amostras, { agora });
  assert.equal(forte.gold.valor, 90_000);
  assert.equal(forte.gold.poucas, true);
  assert.equal(forte.raridade.topPct, 8);
});

test('Evoluir ou Mega: lucro já descontando a pedra e o valor de vender como está', () => {
  const op = opcoesDeEvolucao({
    pk: { nivel: 100 },
    atual: { gold: { liquido: 1000 } },
    destinos: [
      { speciesId: 6, nome: 'Charizard', pedra: 'Fire Stone', nivel: 80 },
      { speciesId: 999, nome: 'Mega X', pedra: 'Charizardite X', nivel: 0 },
      { speciesId: 7, nome: 'Sem vendas', pedra: null, nivel: 0 },
    ],
    avaliar: (id) => (id === 6 ? { gold: { liquido: 9000 } } : id === 999 ? { gold: { liquido: 50_000 } } : null),
    precoPedra: (n) => (n === 'Fire Stone' ? 2000 : null),
  });
  assert.equal(op[0].nome, 'Charizard');
  assert.equal(op[0].lucro, 6000);
  assert.equal(op[0].nivelOk, true);
  assert.equal(op.find((x) => x.speciesId === 999).semPreco, 'sem preço da Charizardite X');
  assert.equal(op.find((x) => x.speciesId === 7).semPreco, 'sem vendas do destino');
});

test('PvP: nível que conta igual ao do jogo (ginásio 0,45, guerra 0,20, showdown até 150)', () => {
  const p = nivelNoPvp(1000);
  assert.equal(p.ranqueado, 352);
  assert.equal(p.guerra, 219);
  assert.equal(p.showdown, 150);
  assert.equal(nivelNoPvp(120).ranqueado, 120);
  assert.equal(nivelNoPvp(3443).ranqueado, 614);
  assert.ok(ganhoPorNiveis(200).ranqueado > ganhoPorNiveis(3000).ranqueado, 'upar o mais baixo rende mais');
});

test('Guardião: Tabela de Preços só no formato da tela oficial; loot contado nos abates', async () => {
  const { Guardiao } = await import('../nucleo/guardiao.js');
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const ok = (m) => g.avaliar('a', m).ok;
  assert.equal(ok({ t: 'market.historicoGlobal', pagina: 0, seq: 1, tipo: 'pokemon', busca: 'Nincada' }), true);
  assert.equal(ok({ t: 'market.historicoGlobal', pagina: 1, seq: 2, tipo: 'pokemon', busca: 'Nincada', soShiny: 1 }), true);
  assert.equal(ok({ t: 'market.historicoGlobal', pagina: 5, seq: 3, tipo: 'pokemon', busca: 'Nincada' }), false, 'no máximo 5 páginas');
  assert.equal(ok({ t: 'market.historicoGlobal', pagina: 0, seq: 4, tipo: 'item', busca: 'Nincada' }), false);
  assert.equal(ok({ t: 'market.historicoGlobal', pagina: 0, seq: 5, tipo: 'pokemon', busca: 'Nincada', preco: 1 }), false, 'campo a mais');
  assert.equal(ok({ t: 'market.comprar', id: 1 }), false, 'comprar continua fora');
  const { contarEvento, metricasNovas } = await import('../nucleo/metricas.js');
  const m = metricasNovas(0);
  contarEvento(m, { k: 'morte', quem: 'selvagem', drops: [{ itemId: 31, qtd: 2 }, { itemId: 70011 }] });
  contarEvento(m, { k: 'morte', quem: 'selvagem', drops: [{ itemId: 31, qtd: 1 }] });
  assert.deepEqual(m.drops, { 31: 3, 70011: 1 });
});

test('Mercado: preço de sempre não é oferta; loot com nome; aviso só com histórico', async () => {
  const { precoDeSempre, avaliarAnuncios, ofertasParaAviso, lootDaSessao } = await import('../nucleo/avaliacao.js');
  const agora = 10 * 3_600_000;
  const hist = [[agora - 2 * 3_600_000, 30000, 2], [agora - 3_600_000, 30500, 2], [agora - 600_000, 30000, 2]];
  assert.equal(precoDeSempre(hist, 'gold', 30000, { agora }).deSempre, true);
  assert.equal(precoDeSempre(hist, 'gold', 25000, { agora }).deSempre, false, 'caiu mais de 5%: oferta');
  assert.equal(precoDeSempre(hist.slice(-2), 'gold', 30000, { agora }).conhecido, false, 'poucas leituras');
  const linhas = new Map([[109, { itemId: 109, minGold: 30000, mediaGold: 57386, vendidosGold: 2_517_018 }]]);
  const semHist = avaliarAnuncios(linhas, { agora });
  assert.equal(semHist[0].veredito.id, 'excepcional');
  assert.equal(ofertasParaAviso(semHist).length, 0, 'sem histórico, sem aviso');
  const comHist = avaliarAnuncios(linhas, { agora, historico: { 109: hist } });
  assert.equal(comHist[0].veredito.id, 'bom');
  assert.equal(comHist[0].deSempre, true);
  assert.equal(ofertasParaAviso(comHist).length, 0);
  const caiu = avaliarAnuncios(new Map([[109, { itemId: 109, minGold: 22000, mediaGold: 57386, vendidosGold: 2_517_018 }]]), { agora, historico: { 109: hist } });
  assert.equal(caiu[0].veredito.id, 'excepcional');
  assert.equal(ofertasParaAviso(caiu).length, 1);
  const catalogo = new Map([[23, { nome: 'Cocoon Stone', npc: 5000, categoria: 'stone' }]]);
  const l = lootDaSessao({ drops: { 'n:Cocoon Stone': 2, 23: 1 }, horas: 1, linhas: new Map([[23, { itemId: 23, mediaGold: 20000, vendidosGold: 100 }]]), catalogo });
  assert.equal(l.itens[0].qtd, 3);
  const { contarEvento, metricasNovas } = await import('../nucleo/metricas.js');
  const m = metricasNovas(0);
  contarEvento(m, { k: 'morte', quem: 'selvagem', drops: [{ nome: 'Cocoon Stone', qtd: 1 }, { itemId: 23 }] });
  contarEvento(m, { k: 'bossMorto', valor: 10, drops: [{ itemId: 70000, qtd: 3 }] });
  assert.deepEqual(m.drops, { 'n:Cocoon Stone': 1, 23: 1, 70000: 3 });
});

test('Poções: qual sai mais barata pela vida perdida por hora (caso real do Charizard 21.189 de vida)', async () => {
  const { custoDaCura } = await import('../nucleo/avaliacao.js');
  const opcoes = [['Small Potion', 50], ['Great Potion', 150], ['Ultra Potion', 400], ['Hyper Potion', 800], ['Ultimate Potion', 1500], ['Golden Potion', 2500]].map(([nome, preco], id) => ({ id, nome, preco }));
  const c = custoDaCura({ usadas: [{ nome: 'Small Potion', qtd: 48148, preco: 50 }], horas: 3.935, maxHp: 21189, limiar: 0.9, opcoes });
  assert.equal(Math.round(c.hpH), 734_150);
  assert.equal(Math.round(c.atualH), 611_792);
  assert.equal(c.melhor.nome, 'Ultimate Potion', 'com 90%, a Ultimate cura até o que falta (2.119)');
  assert.ok(Math.abs(c.melhor.custoH - 519_660) < 1000, `${c.melhor.custoH}`);
  assert.equal(c.melhorSugerido.nome, 'Golden Potion', 'com 50%, a Golden cura 10.594 por 2.500');
  assert.ok(Math.abs(c.melhorSugerido.custoHSugerido - 173_240) < 1000, `${c.melhorSugerido.custoHSugerido}`);
  assert.equal(custoDaCura({ usadas: [], horas: 2, maxHp: 1000, opcoes }), null);
});
