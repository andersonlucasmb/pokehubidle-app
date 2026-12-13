import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DIARIA_PADRAO, extrasDoPokemon, faixasDaTaxa, nomeDoDiscoZmove, precoParaReceber, regrasDoAnuncio, simularAnuncio,
  sugestaoDeAnuncio, tendenciaDaEspecie, valorDosExtras,
} from '../nucleo/precificador.js';
import { amostrasDaTabela, avaliarPokemon, liquidoDaVenda } from '../nucleo/avaliacao.js';

const DIA = 86_400_000;

test('simulador: pokémon em ouro paga 15% e a diária em ouro', () => {
  const r = simularAnuncio({ tipo: 'pokemon', moeda: 'gold', preco: 1_000_000, dias: 7 });
  assert.equal(r.ok, true);
  assert.equal(r.taxa, 150_000);
  assert.equal(r.liquido, 850_000);
  assert.deepEqual(r.diaria, { porDia: DIARIA_PADRAO, dias: 7, total: 700_000 });
  assert.equal(r.resultadoOuro, 150_000);
  assert.equal(r.faixas, null);
});

test('simulador: pokémon em gemas paga por faixa, arredondado para cima, e a diária em ouro', () => {
  const r = simularAnuncio({ tipo: 'pokemon', moeda: 'orb', preco: 6000, dias: 1 });
  assert.equal(r.taxa, 590); // 65 + 450 + 75
  assert.equal(r.liquido, 5410);
  assert.equal(r.faixas.length, 3);
  assert.equal(r.resultadoGemas, 5410);
  assert.equal(r.resultadoOuro, -DIARIA_PADRAO);
  assert.equal(simularAnuncio({ tipo: 'pokemon', moeda: 'orb', preco: 3 }).taxa, 1); // a gema é inteira
  assert.equal(faixasDaTaxa(501).taxa, Math.ceil(65 + 0.1));
});

test('simulador: item sem diária, preço por unidade, dias e preço mínimo', () => {
  const r = simularAnuncio({ tipo: 'item', moeda: 'gold', preco: 1000, qtd: 10, dias: 30 });
  assert.equal(r.total, 10_000);
  assert.equal(r.taxa, 1500);
  assert.equal(r.diaria, null);
  assert.equal(simularAnuncio({ tipo: 'item', moeda: 'orb', preco: 100 }).taxa, 15);
  assert.equal(simularAnuncio({ preco: 1 }).ok, false);
  assert.equal(simularAnuncio({ preco: 10, dias: 99 }).diaria.dias, 30);
  assert.equal(simularAnuncio({ preco: 10, dias: 0 }).diaria.dias, 1);
  // O jogo pode mandar outra diária.
  assert.equal(simularAnuncio({ preco: 10, dias: 2, regras: { taxaDiaria: 50_000, diasMax: 10 } }).diaria.total, 100_000);
  assert.deepEqual(regrasDoAnuncio({ taxaDiaria: 'x', diasMin: 0 }), { diaria: DIARIA_PADRAO, diasMin: 1, diasMax: 30 });
});

test('simulador: o menor preço que deixa o valor pedido na mão', () => {
  for (const [tipo, moeda, alvo, qtd] of [['pokemon', 'gold', 850_000, 1], ['pokemon', 'orb', 5410, 1], ['pokemon', 'orb', 1, 1], ['item', 'gold', 8500, 10], ['item', 'orb', 77, 3]]) {
    const u = precoParaReceber({ liquido: alvo, tipo, moeda, qtd });
    const recebe = (x) => liquidoDaVenda(x * (tipo === 'item' ? qtd : 1), moeda, tipo);
    assert.ok(recebe(u) >= alvo, `${tipo} ${moeda} ${alvo}`);
    assert.ok(u === 2 || recebe(u - 1) < alvo, `${tipo} ${moeda} ${alvo} mínimo`);
  }
  assert.equal(precoParaReceber({ liquido: 8500, tipo: 'item', moeda: 'gold', qtd: 10 }), 1000);
  assert.equal(precoParaReceber({ liquido: 0 }), null);
});

test('sugestão: rápido, sugerido e alto, com o líquido', () => {
  const s = sugestaoDeAnuncio({ valor: 1000, faixa: [800, 1300], parecidas: 7, poucas: false }, 'gold');
  assert.deepEqual(s.rapido, { preco: 800, liquido: 680 });
  assert.deepEqual(s.sugerido, { preco: 1000, liquido: 850 });
  assert.deepEqual(s.alto, { preco: 1300, liquido: 1105 });
  assert.equal(sugestaoDeAnuncio(null, 'gold'), null);
});

test('Z-Move e AoE: os golpes do pokémon e o preço dos discos', () => {
  assert.deepEqual(extrasDoPokemon({ tmElemental: 'Fire', tmAoe: true }), { zmove: 'Fire', aoe: true });
  assert.deepEqual(extrasDoPokemon({ tm_aoe: 'true' }), { zmove: null, aoe: true });
  assert.deepEqual(extrasDoPokemon({}), { zmove: null, aoe: false });
  assert.equal(nomeDoDiscoZmove('fire'), 'Fire-Type TM Disk');
  const precos = { 'Fire-Type TM Disk': { gold: 1000, orb: 10 }, 'AoE TM Disk': { gold: 3000, orb: null } };
  const v = valorDosExtras({ zmove: 'FIRE', aoe: true }, (n) => precos[n]);
  assert.equal(v.gold, 4000);
  assert.equal(v.orb, null); // um disco sem preço em gemas: sem total em gemas
  assert.equal(valorDosExtras({ zmove: null, aoe: false }, () => null), null);
});

test('avaliação: venda que diz o Z-Move pesa mais quando é igual à do seu pokémon', () => {
  const agora = Date.now();
  const linhas = [];
  for (let i = 0; i < 6; i++) linhas.push({ tipo: 'pokemon', moeda: 'gold', bruto: 1000, em: agora - i * DIA, ficha: { speciesId: 1, shiny: false, level: 100, tmElemental: null, tmAoe: false } });
  for (let i = 0; i < 6; i++) linhas.push({ tipo: 'pokemon', moeda: 'gold', bruto: 3000, em: agora - i * DIA, ficha: { speciesId: 1, shiny: false, level: 100, tmElemental: 'Fire', tmAoe: false } });
  const amostras = amostrasDaTabela(linhas, { speciesId: 1, notaDe: () => 6 });
  assert.equal(amostras[0].extras.zmove, false);
  assert.equal(amostras[6].extras.zmove, true);
  const com = avaliarPokemon({ nota: 6, nivel: 100, extras: { zmove: 'Fire', aoe: false } }, amostras, { agora });
  const sem = avaliarPokemon({ nota: 6, nivel: 100, extras: { zmove: null, aoe: false } }, amostras, { agora });
  assert.equal(com.gold.valor, 3000);
  assert.equal(sem.gold.valor, 1000);
  assert.ok(com.vendasComExtras > 0);
  // Vendas sem esses campos (o que a Tabela de Preços manda hoje): sem peso extra.
  const semCampos = amostrasDaTabela([{ tipo: 'pokemon', moeda: 'gold', bruto: 500, em: agora, ficha: { speciesId: 1, level: 100 } }], { speciesId: 1, notaDe: () => 6 });
  assert.equal(semCampos[0].extras, undefined);
});

test('tendência: compara pokémon de nota parecida (7 dias contra antes)', () => {
  const agora = Date.now();
  const amostras = [];
  // Preço sobe 30% nos últimos 7 dias; a nota muda o preço (e muda de mistura entre as janelas).
  for (let i = 0; i < 12; i++) {
    const nota = 5 + (i % 4);
    amostras.push({ em: agora - (10 + i) * DIA, preco: Math.round(1000 * Math.exp(0.4 * (nota - 6))), moeda: 'gold', nota });
  }
  for (let i = 0; i < 6; i++) {
    const nota = 8;
    amostras.push({ em: agora - i * DIA, preco: Math.round(1300 * Math.exp(0.4 * (nota - 6))), moeda: 'gold', nota });
  }
  const t = tendenciaDaEspecie(amostras, { moeda: 'gold', agora });
  assert.equal(t.janela, '7d');
  assert.equal(t.recentes, 6);
  assert.equal(t.anteriores, 12);
  assert.ok(Math.abs(t.variacao - 30) < 3, `variação ${t.variacao}`);
  assert.equal(t.poucas, false);
  assert.equal(t.semanas.length, 4);
  assert.equal(t.ajustePorNota, true);
  // Poucas vendas recentes: sem seta.
  const p = tendenciaDaEspecie(amostras.slice(0, 13), { moeda: 'gold', agora });
  assert.equal(p.poucas, true);
  assert.equal(p.variacao, null);
  // Outra moeda: nada.
  assert.equal(tendenciaDaEspecie(amostras, { moeda: 'orb', agora }).vendas, 0);
  // Espécie muito vendida (só os últimos dias lidos): metade contra metade.
  const curtas = Array.from({ length: 20 }, (_, i) => ({ em: agora - i * 0.2 * DIA, preco: i < 10 ? 120 : 100, moeda: 'gold', nota: 6 }));
  const c = tendenciaDaEspecie(curtas, { moeda: 'gold', agora });
  assert.equal(c.janela, 'metade');
  assert.ok(Math.abs(c.variacao - 20) < 0.5);
});
