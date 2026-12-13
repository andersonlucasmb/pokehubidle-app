import test from 'node:test';
import assert from 'node:assert/strict';
import { VarreduraPotencial, ehOutland, especiesParaPrecos, formasFinais, ganhoDoAnuncio, notaNaEvolucaoFinal, ordenarVitrine, pedidoDaVitrine, normalizarFiltro } from '../nucleo/mercado-potencial.js';
import { Guardiao } from '../nucleo/guardiao.js';

// Linha de mentira: 1 -> 2 -> 3 (final), com Mega 3003 do 3 (sem versão Shiny); 10 já é final; 99 é lendário.
const esp = (pokeId, name, fator, evolvesToId = null) => ({ pokeId, name, fator, evolvesToId, looktype: pokeId + 100 });
const especies = new Map([[1, esp(1, 'Um', 1, 2)], [2, esp(2, 'Dois', 1.1, 3)], [3, esp(3, 'Tres', 1.2)], [3003, esp(3003, 'Mega Tres', 1.3)], [10, esp(10, 'Dez', 1)], [99, esp(99, 'Lenda', 1)]]);
const mod = {
  nota: { notaDePokemon: (pk, e) => Math.min(10, (pk.ivs.reduce((s, x) => s + x, 0) / 192) * 10 * e.fator) },
  megas: { isMegaPokeId: (id) => id >= 3000, megaPorPokeId: (id) => (id === 3003 ? { dex: 3, semShiny: true } : null), megaTemShiny: (m) => !m.semShiny },
  mistico: { ehLendarioOuMitico: (id) => id === 99 },
  ramificadas: {
    destinosDeEvolucao: (e, buscar) => {
      const d = [];
      if (e.evolvesToId) d.push({ pokeId: e.evolvesToId, especie: buscar(e.evolvesToId), temArte: true });
      if (e.pokeId === 3) d.length = 0;
      return d;
    },
  },
};
const ficha = (speciesId, extra = {}) => ({ speciesId, ivs: [16, 16, 16, 16, 16, 16], quality: 1, potencia: 1, shiny: false, level: 60, ...extra });

test('Potencial: formas finais sem o módulo do jogo, Mega separada', () => {
  const buscar = (id) => especies.get(id);
  const { finais, megas } = formasFinais(especies.get(1), { mod, buscar });
  assert.deepEqual(finais.map((f) => f.pokeId), [3]);
  assert.deepEqual(megas.map((f) => f.pokeId), []);
  const comPotencial = { ...mod, potencial: { formasFinaisDaEspecie: () => [especies.get(3), especies.get(3003)] } };
  const r = formasFinais(especies.get(1), { mod: comPotencial, buscar });
  assert.deepEqual(r.finais.map((f) => f.pokeId), [3]);
  assert.deepEqual(r.megas.map((f) => f.pokeId), [3003]);
});

test('Potencial: nota agora, na evolução final e na Mega (shiny só Mega com Shiny)', () => {
  const comPotencial = { ...mod, potencial: { formasFinaisDaEspecie: (e) => (e.pokeId === 10 ? [e] : [especies.get(3), especies.get(3003)]) } };
  const r = notaNaEvolucaoFinal(ficha(1), { mod: comPotencial, especies });
  assert.equal(r.atual, 5);
  assert.equal(r.final.nome, 'Tres');
  assert.ok(Math.abs(r.final.nota - 6) < 1e-9);
  assert.ok(Math.abs(r.mega.nota - 6.5) < 1e-9);
  assert.equal(r.jaFinal, false);
  assert.equal(notaNaEvolucaoFinal(ficha(1, { shiny: true }), { mod: comPotencial, especies }).mega, null, 'Mega sem versão Shiny');
  const dez = notaNaEvolucaoFinal(ficha(10), { mod: comPotencial, especies });
  assert.equal(dez.jaFinal, true);
  assert.equal(dez.final.nome, 'Dez');
  assert.equal(notaNaEvolucaoFinal(ficha(99), { mod, especies }), null, 'lendário não tem nota');
});

test('Potencial: o pedido da vitrine passa no Guardião; compra e campo estranho não', () => {
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const ok = (m) => g.avaliar('Conta', m).ok;
  assert.equal(ok(pedidoDaVitrine(3)), true);
  assert.equal(ok(pedidoDaVitrine(0, { notaMin: '8.5' })), true);
  assert.equal(ok({ ...pedidoDaVitrine(0), comprar: 1 }), false, 'campo a mais');
  assert.equal(ok({ t: 'market.comprar', id: 1 }), false, 'comprar nunca');
  assert.equal(ok({ ...pedidoDaVitrine(0), notaMin: '9; drop' }), false);
  assert.equal(ok({ ...pedidoDaVitrine(0), tipo: 'item' }), false);
});

test('Potencial: varredura página a página, pausa e tira o que sumiu', () => {
  const v = new VarreduraPotencial({ pausaMs: 1000, esperaMs: 100 });
  const avaliar = (a) => notaNaEvolucaoFinal(a.ficha, { mod, especies });
  const anuncio = (id, speciesId, preco, ivs = 16) => ({ id, tipo: 'pokemon', ficha: ficha(speciesId, { ivs: Array(6).fill(ivs) }), preco, moeda: 'gold', vendedor: 'X' });
  let m = v.proximoPedido(0);
  assert.equal(m.t, 'market.listar');
  assert.equal(m.pagina, 0);
  assert.equal(v.proximoPedido(50), null, 'esperando a resposta');
  v.receber({ pagina: 0, total: 3, porPagina: 2, linhas: [anuncio(1, 1, 100), anuncio(2, 10, 50, 20)] }, avaliar, 60);
  m = v.proximoPedido(70);
  assert.equal(m.pagina, 1);
  v.receber({ pagina: 1, total: 3, porPagina: 2, linhas: [anuncio(3, 99, 10)] }, avaliar, 80);
  assert.equal(v.resumo().emAndamento, false);
  assert.equal(v.anuncios.size, 2, 'lendário fica fora');
  assert.deepEqual(v.melhores().map((x) => x.id), [2, 1], 'Dez (6,25) antes de Um (final 6,00)');
  assert.equal(v.proximoPedido(500), null, 'pausa entre varreduras');
  m = v.proximoPedido(1100);
  assert.equal(m.pagina, 0);
  v.receber({ pagina: 0, total: 1, porPagina: 2, linhas: [anuncio(2, 10, 50, 20)] }, avaliar, 1200);
  assert.deepEqual([...v.anuncios.keys()], [2], 'o anúncio 1 sumiu na varredura completa');
  // sem resposta: pede a mesma página de novo depois da espera
  v.proximoPedido(3000);
  assert.equal(v.proximoPedido(3050), null);
  assert.equal(v.proximoPedido(3200).pagina, 0);
  const salvo = JSON.parse(JSON.stringify(v.paraSalvar()));
  const w = new VarreduraPotencial();
  w.carregar(salvo);
  assert.equal(w.anuncios.size, 1);
});

test('Potencial: filtro da leitura (moeda, shiny, nota) vai no pedido e passa no Guardião', () => {
  assert.deepEqual(normalizarFiltro({ moeda: 'gold', soShiny: 1, notaMin: '6,5' }), { moeda: 'gold', soShiny: true, notaMin: '6.5', outland: '' });
  assert.deepEqual(normalizarFiltro({ moeda: 'diamante', notaMin: 'x' }), { moeda: '', soShiny: false, notaMin: '', outland: '' });
  const m = pedidoDaVitrine(2, { moeda: 'orb', soShiny: true, notaMin: '7' });
  assert.deepEqual(m.criterios, ['nota'], 'da maior nota para a menor');
  assert.equal(m.moeda, 'orb');
  assert.equal(m.soShiny, true);
  assert.equal(m.notaMin, '7');
  const g = new Guardiao({ comandosPorMinuto: 100 });
  assert.equal(g.avaliar('Conta', m).ok, true);
  assert.equal(g.avaliar('Conta', pedidoDaVitrine(0, { moeda: 'gold', notaMin: '6.25' })).ok, true);
});

test('Potencial: Ler agora com Só ouro recomeça a leitura e tira o que é em gemas', () => {
  const v = new VarreduraPotencial({ pausaMs: 1000, esperaMs: 100 });
  const avaliar = (a) => notaNaEvolucaoFinal(a.ficha, { mod, especies });
  const anuncio = (id, moeda) => ({ id, tipo: 'pokemon', ficha: ficha(1), preco: 10, moeda, vendedor: 'X' });
  v.proximoPedido(0);
  v.receber({ pagina: 0, total: 2, porPagina: 24, linhas: [anuncio(1, 'gold'), anuncio(2, 'orb')] }, avaliar, 10);
  assert.equal(v.anuncios.size, 2);
  assert.equal(v.proximoPedido(20), null, 'em pausa');
  const m = v.reiniciar({ moeda: 'gold' }, 30);
  assert.equal(m.moeda, 'gold');
  assert.equal(m.pagina, 0);
  assert.equal(v.prioridade, true);
  assert.deepEqual([...v.anuncios.keys()], [1]);
  v.receber({ pagina: 0, total: 1, porPagina: 24, linhas: [anuncio(1, 'gold')] }, avaliar, 40);
  assert.equal(v.prioridade, false);
  assert.equal(v.resumo().filtro.moeda, 'gold');
  const w = new VarreduraPotencial();
  w.carregar(JSON.parse(JSON.stringify(v.paraSalvar())));
  assert.equal(w.filtro.moeda, 'gold', 'o filtro fica salvo');
});

test('Potencial: filtro de Outland (sem = opção da tela oficial; só = filtrado pelo hub)', () => {
  assert.equal(ehOutland(2001), true);
  assert.equal(ehOutland(2059), true);
  assert.equal(ehOutland(10520), true);
  assert.equal(ehOutland(6), false);
  assert.equal(ehOutland(13006), false, 'Orre não é Outland');
  assert.equal(normalizarFiltro({ outland: 'so' }).outland, 'so');
  assert.equal(normalizarFiltro({ outland: 'qualquer' }).outland, '');
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const sem = pedidoDaVitrine(0, { outland: 'sem' });
  assert.equal(sem.semOutland, true);
  assert.equal(g.avaliar('Conta', sem).ok, true);
  const so = pedidoDaVitrine(0, { outland: 'so' });
  assert.equal(so.semOutland, false, 'a vitrine do jogo não tem "só Outland": lê tudo e o hub filtra');
  assert.equal(g.avaliar('Conta', so).ok, true);
  // Leitura com "Só Outland": guarda só as variantes.
  const esp2 = new Map([...especies, [2005, esp(2005, 'Um', 1)]]);
  const avaliar = (a) => notaNaEvolucaoFinal(a.ficha, { mod, especies: esp2 });
  const anuncio = (id, speciesId) => ({ id, tipo: 'pokemon', ficha: ficha(speciesId), preco: 10, moeda: 'gold', vendedor: 'X' });
  const v = new VarreduraPotencial({ pausaMs: 1000, esperaMs: 100 });
  v.proximoPedido(0);
  v.receber({ pagina: 0, total: 2, porPagina: 24, linhas: [anuncio(1, 10), anuncio(2, 2005)] }, avaliar, 10);
  assert.deepEqual([...v.anuncios.keys()].sort(), [1, 2]);
  v.reiniciar({ outland: 'so' }, 30);
  assert.deepEqual([...v.anuncios.keys()], [2], 'tira o normal na hora');
  v.receber({ pagina: 0, total: 2, porPagina: 24, linhas: [anuncio(1, 10), anuncio(2, 2005)] }, avaliar, 40);
  assert.deepEqual([...v.anuncios.keys()], [2]);
  v.reiniciar({ outland: 'sem' }, 50);
  assert.equal(v.anuncios.size, 0, 'sem Outland tira a variante');
});

test('Potencial: ganho na revenda pela média e ordem por ganho em ouro ou em gemas', () => {
  const av = { gold: { valor: 1000, liquido: 850, parecidas: 9, poucas: false }, orb: { valor: 100, liquido: 90, parecidas: 2, poucas: true } };
  assert.deepEqual(ganhoDoAnuncio({ moeda: 'gold', preco: 600 }, av), { mercado: { valor: 1000, liquido: 850, parecidas: 9, poucas: false }, ganho: 250 });
  assert.equal(ganhoDoAnuncio({ moeda: 'orb', preco: 120 }, av).ganho, -30);
  assert.deepEqual(ganhoDoAnuncio({ moeda: 'orb', preco: 1 }, { gold: av.gold, orb: null }), { mercado: null, ganho: null }, 'sem venda em gemas: sem ganho');
  assert.deepEqual(ganhoDoAnuncio({ moeda: 'gold', preco: 1 }, null), { mercado: null, ganho: null });
  const x = (id, moeda, nota, ganho) => ({ id, moeda, preco: 1, notaAtual: nota, final: { nota }, ganho });
  const lista = [x(1, 'gold', 9, 10), x(2, 'gold', 5, 500), x(3, 'orb', 8, 30), x(4, 'gold', 7, null), x(5, 'orb', 6, 90), x(6, 'gold', 8, -20)];
  assert.deepEqual(ordenarVitrine(lista, 'nota').map((a) => a.id), [1, 3, 6, 4, 5, 2]);
  assert.deepEqual(ordenarVitrine(lista, 'ouro').map((a) => a.id), [2, 1, 6, 4], 'só ouro; sem preço lido no fim');
  assert.deepEqual(ordenarVitrine(lista, 'gemas').map((a) => a.id), [5, 3]);
  assert.deepEqual(ordenarVitrine(lista, 'qualquer').map((a) => a.id), [1, 3, 6, 4, 5, 2]);
});

test('Potencial: espécies para a Tabela de Preços — na ordem da lista, sem repetir, e só as novas contam no limite', () => {
  const x = (speciesId, shiny = false) => ({ speciesId, shiny });
  const lista = [x(1), x(2), x(1), x(3, true), x(3), x(4), x(5), x(6)];
  const jaTem = new Set(['1:0', '2:0']);
  const r = especiesParaPrecos(lista, { pular: (k) => jaTem.has(k), max: 3 });
  assert.deepEqual(r.map((e) => e.k), ['3:1', '3:0', '4:0'], 'as já lidas não gastam o limite');
  assert.equal(r[0].shiny, true);
  assert.deepEqual(especiesParaPrecos(lista, { max: 2 }).map((e) => e.k), ['1:0', '2:0']);
  assert.deepEqual(especiesParaPrecos([], {}), []);
});
