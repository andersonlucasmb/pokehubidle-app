import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Guardiao } from '../nucleo/guardiao.js';
import { RegistroDeCompras, ehContaSua, normalizarCotacao, pedidoDeCotacao, pedidoDoAnuncio, pedidoDoLote, retencaoRestante, textoDaRecusa } from '../nucleo/compras.js';
import { RegistroDiscord, codigoValido, ehAvisoDoDiscord, mascararCodigo, normalizarCodigo, textoDoAviso } from '../nucleo/resgate-discord.js';
import { normalizarPrefs } from '../nucleo/avisos.js';

const anuncio = { id: 901, preco: 2_400_000, moeda: 'gold', qtd: 1, vendedor: 'TreinadorA', compravelEm: null };
const compra = { t: 'market.comprar', id: 901, qtd: 1, preco: 2_400_000, moeda: 'gold', sorteioUi: 1 };

test('Guardião: compra no Mercado só sai logo depois do clique, uma vez', () => {
  let agora = 1_000_000;
  const g = new Guardiao({ agora: () => agora });
  assert.equal(g.avaliar('A', compra).ok, false, 'sem clique, não sai');
  g.autorizar('A', 'market.comprar');
  assert.equal(g.avaliar('B', compra).ok, false, 'o clique é da conta A, não da B');
  assert.equal(g.avaliar('A', compra).ok, true);
  assert.equal(g.avaliar('A', compra).ok, false, 'um clique vale um pedido');
  g.autorizar('A', 'market.comprar');
  agora += 16_000;
  assert.equal(g.avaliar('A', compra).ok, false, 'o clique vence em 15 s');
  assert.equal(g.autorizar('A', 'shop.buy'), false, 'só os pedidos que precisam de clique');
});

test('Guardião: Gemas só com a opção ligada; formato igual ao da tela', () => {
  const g = new Guardiao();
  const emGemas = { ...compra, preco: 950, moeda: 'orb' };
  g.autorizar('A', 'market.comprar');
  assert.match(g.avaliar('A', emGemas).motivo, /Gemas desligada/);
  g.gemasLiberadas = true;
  g.autorizar('A', 'market.comprar');
  assert.equal(g.avaliar('A', emGemas).ok, true);
  g.autorizar('A', 'market.comprar');
  assert.match(g.avaliar('A', { ...compra, extra: 1 }).motivo, /formato/, 'campo a mais não passa');
  const lote = { t: 'market.comprarLote', tipo: 'item', itemId: 23, moeda: 'gold', qtd: 40, precoMax: 3500, totalMax: 131_200 };
  g.autorizar('A', 'market.comprarLote');
  assert.equal(g.avaliar('A', lote).ok, true);
  g.autorizar('A', 'market.comprarLote');
  assert.match(g.avaliar('A', { ...lote, totalMax: 40 * 3500 + 1 }).motivo, /formato/, 'total acima de qtd × preço máximo não passa');
  assert.equal(g.avaliar('A', { t: 'market.cotarLote', tipo: 'item', itemId: 23, moeda: 'gold', qtd: 40, seq: 3 }).ok, true, 'cotação é só leitura');
  assert.equal(g.avaliar('A', { t: 'market.item', itemId: 23, moeda: 'gold' }).ok, false, 'fora da lista: o hub não precisa');
  assert.equal(g.avaliar('A', { t: 'market.anuncio', itemId: 23 }).ok, false, 'anunciar nunca passa');
  assert.equal(g.avaliar('A', { t: 'market.cancelar', id: 1 }).ok, false);
  assert.equal(g.avaliar('A', { t: 'convite.resgatar', codigo: 'ABCDEFGH23' }).ok, false, 'resgate também precisa do clique');
  g.autorizar('A', 'convite.resgatar');
  assert.equal(g.avaliar('A', { t: 'convite.resgatar', codigo: 'ABCDEFGH23' }).ok, true);
  g.autorizar('A', 'convite.resgatar');
  assert.equal(g.avaliar('A', { t: 'convite.resgatar', codigo: 'abc' }).ok, false);
});

test('Compra de anúncio: retenção, saldo, Gemas e o pedido igual ao da tela', () => {
  const agora = 5_000_000;
  assert.deepEqual(pedidoDoAnuncio(anuncio, { saldo: 3_000_000, agora }).msg, compra);
  assert.match(pedidoDoAnuncio(anuncio, { saldo: 100, agora }).motivo, /saldo insuficiente/);
  assert.match(pedidoDoAnuncio({ ...anuncio, compravelEm: agora + 30_000 }, { saldo: 3e6, agora }).motivo, /retenção: libera em 30 s/);
  assert.equal(retencaoRestante({ compravelEm: agora + 30_000 }, agora), 30_000);
  assert.equal(retencaoRestante({ compravelEm: agora - 1 }, agora), 0);
  assert.match(pedidoDoAnuncio({ ...anuncio, moeda: 'orb', preco: 950 }, { saldo: 2000, agora }).motivo, /Gemas desligada/);
  assert.equal(pedidoDoAnuncio({ ...anuncio, moeda: 'orb', preco: 950 }, { saldo: 2000, agora, gemasLiberadas: true }).ok, true);
  assert.equal(pedidoDoAnuncio(null).ok, false);
  assert.equal(ehContaSua('reserva1', ['Treinador', 'Reserva1']), true);
  assert.equal(ehContaSua('Outro', ['Treinador']), false);
});

test('Compra em quantidade: só pela cotação do jogo, que vale 1 min', () => {
  assert.deepEqual(pedidoDeCotacao({ itemId: 23, moeda: 'gold', qtd: 2_000_000, seq: 4 }).msg, { t: 'market.cotarLote', tipo: 'item', itemId: 23, moeda: 'gold', qtd: 1_000_000, seq: 4 });
  assert.equal(pedidoDeCotacao({ itemId: 23, qtd: 0 }).ok, false);
  const cot = { ...normalizarCotacao({ itemId: 23, moeda: 'gold', seq: 4, qtd: 40, pedido: 50, total: 131_200, precoMax: 3500, anuncios: 6, faixas: [{ qtd: 12, preco: 3200, anuncios: 2 }], vendedores: [{ vendedor: 'X', qtd: 12, preco: 3200 }] }), recebidaEm: 10_000 };
  assert.deepEqual(pedidoDoLote(cot, { saldo: 200_000, agora: 20_000 }).msg, { t: 'market.comprarLote', tipo: 'item', itemId: 23, moeda: 'gold', qtd: 40, precoMax: 3500, totalMax: 131_200 });
  assert.match(pedidoDoLote(cot, { saldo: 200_000, agora: 80_000 }).motivo, /mais de 1 min/);
  assert.match(pedidoDoLote(cot, { saldo: 100, agora: 20_000 }).motivo, /saldo insuficiente/);
  assert.match(pedidoDoLote({ ...cot, moeda: 'orb' }, { saldo: 1e9, agora: 20_000 }).motivo, /Gemas desligada/);
  assert.match(pedidoDoLote({ ...cot, qtd: 0 }, { saldo: 1e9, agora: 20_000 }).motivo, /ninguém/);
  assert.equal(pedidoDoLote(null).ok, false);
});

test('Registro de compras: resultado pelos eventos do jogo', () => {
  let agora = 1000;
  const r = new RegistroDeCompras([], { agora: () => agora });
  const a = r.anotar({ nick: 'A', tipo: 'anuncio', descricao: 'Dratini', valor: 10, anuncioId: 901 });
  const b = r.anotar({ nick: 'A', tipo: 'lote', descricao: '40× Cocoon', valor: 100, qtd: 40, itemId: 23 });
  r.aoEvento('A', { k: 'mktSorteio', id: 901, fase: 'entrou' });
  assert.equal(a.estado, 'sorteio');
  r.aoEvento('A', { k: 'mktSorteio', id: 901, fase: 'fim', ok: false, perdeu: true });
  assert.equal(a.estado, 'perdeu');
  r.aoEvento('A', { k: 'marketCompradoLote', itemId: 23, qtd: 30, pedido: 40, total: 90, motivo: 'faltou' });
  assert.equal(b.estado, 'parcial');
  assert.equal(b.qtdComprada, 30);
  assert.match(b.detalhe, /saíram/);
  const c = r.anotar({ nick: 'A', tipo: 'anuncio', descricao: 'Eevee', anuncioId: 903 });
  r.aoEvento('A', { k: 'marketComprado', descricao: 'Eevee nível 55' });
  assert.equal(c.estado, 'comprada');
  const d = r.anotar({ nick: 'A', tipo: 'anuncio', descricao: 'Pidgey', anuncioId: 904 });
  assert.equal(r.aoAviso('A', 'chat.algo'), null);
  r.aoAviso('A', 'market.retencao');
  assert.equal(d.estado, 'recusada');
  const e = r.anotar({ nick: 'A', tipo: 'anuncio', descricao: 'Zubat', anuncioId: 905 });
  r.aoEvento('A', { k: 'tfaPedir', acao: 'compra' });
  assert.equal(e.estado, 'codigo');
  const f = r.anotar({ nick: 'B', tipo: 'anuncio', descricao: 'Abra', anuncioId: 906 });
  agora += 61_000;
  assert.deepEqual(r.vencer().map((x) => x.n), [f.n]);
  assert.equal(f.estado, 'sem-resposta');
  assert.equal(textoDaRecusa('market.qualquer'), 'o jogo recusou (market.qualquer)');
  assert.equal(new RegistroDeCompras(r.paraSalvar()).seq, f.n);
});

test('Discord: código, avisos da tag e o registro por conta', () => {
  assert.equal(normalizarCodigo(' k7q-m2xp 8h4z '), 'K7QM2XP8H4');
  assert.equal(codigoValido('K7QM2XP8H4'), true);
  assert.equal(codigoValido('K7QM'), false);
  const mod = { normalizarCodigo: (b) => String(b).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 10), CODIGO_OK: /^[A-HJ-NP-Z2-9]{10}$/ };
  assert.equal(codigoValido('K7QM2XP8H0', mod), false, 'o alfabeto do jogo não tem 0');
  assert.equal(mascararCodigo('K7QM2XP8H4'), 'K7Q•••••••');
  assert.equal(ehAvisoDoDiscord('tag.creditada'), true);
  assert.equal(ehAvisoDoDiscord('market.retencao'), false);
  assert.match(textoDoAviso('tag.creditada', { qtd: 5, dias: 10 }), /\+5 diamantes, 10 dias/);
  assert.equal(textoDoAviso('outra.chave'), null);
  let agora = 0;
  const r = new RegistroDiscord({}, { agora: () => agora });
  r.anotarResgate('A', 'K7QM2XP8H4');
  assert.equal(r.pendente('A').codigo, 'K7Q•••••••');
  assert.equal(r.pendente('B'), null);
  const v = r.anotarAviso('A', 'tag.vinculadoGanhouFalta', { ganhou: 5, tempo: '9 dias' });
  assert.equal(v.estado, 'resgatado', 'o aviso de vínculo é a resposta do resgate');
  assert.equal(v.diamantes, 5);
  assert.equal(r.situacao.A.situacao, 'contando');
  r.anotarResgate('A', 'H2MXXXXXXX');
  const c = r.aoConvite('A', { marco: 5, premios: [{ tipo: 'diamante', qtd: 10 }] });
  assert.equal(c.estado, 'resgatado');
  assert.equal(c.diamantes, 10);
  r.anotarResgate('A', 'H2MYYYYYYY');
  assert.equal(r.aoConvite('A', { recusa: 'convite.usado' }).estado, 'recusado');
  r.anotarAviso('A', 'tag.avisoRemoveu', {});
  assert.equal(r.situacao.A.situacao, 'sem-tag');
  assert.equal(r.diamantesDaConta('A'), 15);
  r.anotarResgate('A', 'ZZZZZZZZZZ');
  agora += 61_000;
  r.vencer();
  assert.equal(r.daConta('A')[0].estado, 'sem-resposta');
  const salvo = new RegistroDiscord(JSON.parse(JSON.stringify(r.paraSalvar())));
  assert.equal(salvo.situacao.A.situacao, 'sem-tag');
});

test('Preferências: compra em Gemas desligada por padrão', () => {
  assert.equal(normalizarPrefs({}).compras.gemas, false);
  assert.equal(normalizarPrefs({ compras: { gemas: true } }).compras.gemas, true);
  assert.equal(normalizarPrefs({ compras: { gemas: 'sim' } }).compras.gemas, false);
});
