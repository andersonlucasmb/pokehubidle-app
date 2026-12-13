import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LivroCaixa, nomeParaLigar, qtdDaDescricao, diaDe } from '../nucleo/livro-caixa.js';
import { Galeria } from '../nucleo/galeria.js';
import { planejarOuro } from '../nucleo/planejador.js';
import { condicoesDaVitrine } from '../nucleo/avisos.js';
import { comparativoDasContas, normalizarHistorico, anotarDeltas, anotarStatus } from '../nucleo/historico.js';
import { normalizarAlertaPk, normalizarConfig } from '../nucleo/mercado.js';

const H = 3_600_000;

test('Livro-caixa: lançamentos, sem repetir a mesma referência, e o extrato por moeda e categoria', () => {
  const agora = new Date('2026-12-09T15:00:00').getTime();
  const livro = new LivroCaixa({}, { agora: () => agora });
  assert.equal(livro.lancar({ nick: 'A', moeda: 'ouro', valor: 0, cat: 'vendaNpc' }), null, 'valor zero não entra');
  assert.equal(livro.lancar({ nick: 'A', moeda: 'ouro', valor: 5, cat: 'inventada' }), null, 'categoria fora da lista não entra');
  livro.lancar({ nick: 'A', moeda: 'ouro', valor: -250_000, cat: 'lojaOuro', desc: '5.000 Small Potion', ref: 'loja:1', em: agora - 2 * H });
  livro.lancar({ nick: 'A', moeda: 'ouro', valor: -250_000, cat: 'lojaOuro', desc: '5.000 Small Potion', ref: 'loja:1', em: agora - 2 * H });
  livro.lancar({ nick: 'A', moeda: 'ouro', valor: 40_000, cat: 'vendaNpc', desc: 'Rattata', em: agora - H });
  livro.lancar({ nick: 'B', moeda: 'gemas', valor: 300, cat: 'vendaMercado', desc: 'Key Fragment ×3', em: agora - H });
  livro.lancar({ nick: 'A', moeda: 'diamantes', valor: 5, cat: 'diamantesDiscord', desc: 'Tag IDLE', em: agora - 3 * 86_400_000 });
  livro.lancar({ nick: 'A', moeda: 'ouro', valor: 9_999, cat: 'vendaNpc', desc: 'velho', em: agora - 40 * 86_400_000 });
  const hoje = diaDe(agora);
  const e = livro.extrato({ dias: 7, ouroDaCaca: { [hoje]: { A: 1_000_000, B: 500_000 }, '2020-01-01': { A: 1 } }, hoje });
  assert.deepEqual(e.porMoeda.ouro, { entradas: 1_540_000, saidas: 250_000, saldo: 1_290_000 }, 'a loja entra uma vez só; fora do período não conta');
  assert.deepEqual(e.porMoeda.gemas, { entradas: 300, saidas: 0, saldo: 300 });
  assert.equal(e.porMoeda.diamantes.saldo, 5);
  assert.equal(e.porDia.length, 7);
  assert.deepEqual(e.porDia.at(-1), { dia: hoje, entradas: 1_540_000, saidas: 250_000 });
  assert.equal(e.lancamentos.length, 4, 'o ouro dos abates entra por dia e não na lista de lançamentos');
  const soA = livro.extrato({ nick: 'A', dias: 7, ouroDaCaca: { [hoje]: { A: 1_000_000, B: 500_000 } }, hoje });
  assert.equal(soA.porMoeda.ouro.saldo, 790_000);
  assert.equal(soA.porMoeda.gemas.saldo, 0);
  const salvo = new LivroCaixa(JSON.parse(JSON.stringify(livro.paraSalvar())), { agora: () => agora });
  assert.equal(salvo.lancamentos.length, 5);
  assert.equal(salvo.podar(30), 1, 'poda o que passou do prazo');
});

test('Lucro realizado: liga sozinho pelo nome, custo proporcional e ligação na mão', () => {
  let agora = 1_000 * H;
  const livro = new LivroCaixa({}, { agora: () => agora });
  const c1 = livro.lancar({ nick: 'A', moeda: 'ouro', valor: -2_100_000, cat: 'compraMercado', desc: 'Dratini nível 61', qtd: 1 });
  const c2 = livro.lancar({ nick: 'A', moeda: 'ouro', valor: -100_000, cat: 'compraMercado', desc: '10× Key Fragment', qtd: 10 });
  const c3 = livro.lancar({ nick: 'A', moeda: 'gemas', valor: -900, cat: 'compraMercado', desc: 'Eevee nível 50', qtd: 1 });
  livro.lancar({ nick: 'A', moeda: 'ouro', valor: -50_000, cat: 'compraMercado', desc: 'Eevee nível 40', qtd: 1 });
  agora += 48 * H;
  const v1 = livro.lancar({ nick: 'A', moeda: 'ouro', valor: 2_650_000, cat: 'vendaMercado', desc: 'Dratini Nv63' });
  const v2 = livro.lancar({ nick: 'A', moeda: 'ouro', valor: 45_000, cat: 'vendaMercado', desc: 'Key Fragment ×3' });
  const v3 = livro.lancar({ nick: 'A', moeda: 'ouro', valor: 700, cat: 'vendaMercado', desc: 'Eevee Nv52' });
  const v4 = livro.lancar({ nick: 'B', moeda: 'ouro', valor: 10, cat: 'vendaMercado', desc: 'Dratini Nv1' });
  assert.equal(livro.ligacoes[v1.id], c1.id);
  assert.equal(livro.ligacoes[v2.id], c2.id);
  assert.equal(livro.ligacoes[v3.id], undefined, 'duas compras com o mesmo nome: fica para você escolher');
  assert.equal(livro.ligacoes[v4.id], undefined, 'compra de outra conta não serve');
  let r = livro.lucroRealizado();
  assert.deepEqual(r.pares.map((p) => [p.desc, p.custo, p.lucro]).sort(), [['Dratini Nv63', 2_100_000, 550_000], ['Key Fragment ×3', 30_000, 15_000]]);
  assert.deepEqual(r.totais, { ouro: 565_000, gemas: 0 });
  assert.deepEqual(r.semLigar.map((v) => [v.desc, v.opcoes.length]), [['Eevee Nv52', 3]], 'Key Fragment ainda tem 7 em aberto; Dratini já foi');
  assert.equal(livro.ligar(v3.id, c3.id), true);
  assert.equal(livro.ligar(v4.id, c3.id), false, 'não liga venda de uma conta à compra de outra');
  r = livro.lucroRealizado();
  const eevee = r.pares.find((p) => p.vendaId === v3.id);
  assert.equal(eevee.lucro, null, 'comprou em gemas e vendeu em ouro: sem lucro numa moeda só');
  assert.equal(livro.ligar(v1.id, 0), true);
  assert.equal(livro.lucroRealizado().pares.some((p) => p.vendaId === v1.id), false, 'desligada');
  assert.equal(nomeParaLigar('✨ Shiny Lucario Nv80'), 'lucario');
  assert.equal(nomeParaLigar('Lucario nível 80'), 'lucario');
  assert.equal(qtdDaDescricao('40× Cocoon Stone'), 40);
  assert.equal(qtdDaDescricao('Cocoon Stone x1.200'), 1200);
  assert.equal(qtdDaDescricao('Dratini Nv63'), 1);
});

test('Galeria: shiny, shiny do ovo e drops raros, com filtro e contagem', () => {
  let agora = 10 * 86_400_000;
  const g = new Galeria([], { agora: () => agora });
  assert.equal(g.aoEvento('A', { k: 'capturado', pokemon: { shiny: false, nome: 'Rattata' } }).length, 0);
  g.aoEvento('A', { k: 'capturado', pokemon: { shiny: true, nome: 'Rattata', level: 18, quality: 3.1, looktype: 61001, lookShiny: 71001 } }, { hunt: { slug: 'vf', nome: 'Viridian Forest' } });
  agora += 86_400_000;
  g.aoEvento('B', { k: 'morte', quem: 'selvagem', nome: 'Graveler', drops: [{ itemId: 70011, qtd: 2 }, { itemId: 200, qtd: 3 }] }, { nomeDoItem: () => 'Key Fragment' });
  g.aoEvento('B', { k: 'ovoChocou', pokemon: { shiny: true, nome: 'Eevee', level: 1 } });
  g.aoEvento('A', { k: 'bossMorto', nome: 'Boss', drops: [{ itemId: 70012, qtd: 1 }] });
  const tudo = g.lista();
  assert.equal(tudo.total, 4);
  assert.deepEqual(tudo.contagem, { shiny: 1, ovo: 1, drop: 3 });
  assert.equal(tudo.itens[0].nome, 'Fragmento de shiny', 'o mais novo primeiro; sem nome no catálogo, o nome do hub');
  assert.deepEqual(g.lista({ nick: 'A', tipo: 'shiny' }).itens.map((x) => [x.nome, x.hunt, x.lts]), [['Rattata', 'Viridian Forest', [71001, 61001]]]);
  assert.equal(g.lista({ busca: 'eev' }).total, 1);
  agora += 30 * 86_400_000;
  assert.equal(g.lista({ dias: 7 }).total, 0);
  assert.equal(new Galeria(JSON.parse(JSON.stringify(g.paraSalvar()))).itens.length, 4);
});

test('Meta de ouro: quando chega, no lucro por hora (ouro da caça menos o gasto)', () => {
  const agora = 0;
  assert.deepEqual(planejarOuro({ ouroAgora: 50, alvo: 0, lucroH: 10, horasMedidas: 1 }).falta, null);
  assert.equal(planejarOuro({ ouroAgora: 200, alvo: 100, lucroH: 10, horasMedidas: 1, agora }).falta, 0);
  assert.match(planejarOuro({ ouroAgora: 0, alvo: 100, lucroH: 10, horasMedidas: 0.1 }).motivo, /15 min/);
  assert.match(planejarOuro({ ouroAgora: 0, alvo: 100, lucroH: -5, horasMedidas: 1 }).motivo, /gasto é maior/);
  const p = planejarOuro({ ouroAgora: 1_000_000, alvo: 3_000_000, lucroH: 500_000, horasMedidas: 1, agora });
  assert.deepEqual([p.falta, p.horas, p.chegaEm], [2_000_000, 4, 4 * H]);
});

test('Aviso de pokémon da vitrine: só ligado, por ganho na moeda certa ou pela nota final', () => {
  const anuncios = [
    { id: 1, nome: 'Dratini', nivel: 62, preco: 2_400_000, moeda: 'gold', ganho: 235_000, final: { nome: 'Dragonite', nota: 9.42 } },
    { id: 2, nome: 'Lucario', shiny: true, preco: 950, moeda: 'orb', ganho: 300, final: { nota: 9.05 } },
    { id: 3, nome: 'Eevee', preco: 380_000, moeda: 'gold', ganho: -125_000, final: { nome: 'Umbreon', nota: 7.88 } },
  ];
  assert.deepEqual(condicoesDaVitrine(anuncios, { ligado: false, ganhoOuro: 1 }), []);
  assert.deepEqual(condicoesDaVitrine(anuncios, { ligado: true, ganhoOuro: 200_000 }).map((c) => c.alvo), ['compra:pk:1']);
  assert.deepEqual(condicoesDaVitrine(anuncios, { ligado: true, ganhoGemas: 300 }).map((c) => c.chave), ['vitrine:2:950']);
  const n = condicoesDaVitrine(anuncios, { ligado: true, notaFinal: 7.5 });
  assert.equal(n.length, 3);
  assert.match(n[1].titulo, /Shiny Lucario por 950 gemas/);
  assert.match(n[0].texto, /Confirmar/);
  assert.deepEqual(normalizarAlertaPk({ ligado: true, ganhoOuro: '', notaFinal: 12, ganhoGemas: -3 }), { ligado: true, ganhoOuro: null, ganhoGemas: null, notaFinal: 10 });
  assert.equal(normalizarConfig({}).alertaPk.ligado, false);
});

test('Comparativo: as contas lado a lado com horas, por hora e quedas do período', () => {
  const h = normalizarHistorico(null);
  anotarDeltas(h, { nick: 'A', dia: '2026-12-08', delta: { xpTr: 4_000_000, ouro: 1_000_000, ms: 2 * H, capturas: 3 } });
  anotarDeltas(h, { nick: 'B', dia: '2026-12-09', delta: { xpTr: 100, ouro: 50, ms: 60_000 } });
  anotarStatus(h, { nick: 'A', de: 'online', para: 'reconectando', em: new Date('2026-12-09T10:00:00').getTime() });
  const [a, b] = comparativoDasContas(h, ['A', 'B'], { dias: 7, hoje: '2026-12-09' });
  assert.deepEqual([a.nick, a.horas, a.xpH, a.ouroH, a.quedas, a.totais.capturas], ['A', 2, 2_000_000, 500_000, 1, 3]);
  assert.deepEqual([b.xpH, b.ouroH], [null, null], 'menos de 15 min: sem média por hora');
});
