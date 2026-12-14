// Mercado, compras e finanças do app, com o jogo de mentira.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle } from '../nucleo/app/controle.js';

const sockets = [];
class SocketFalso extends Emissor {
  constructor() { super(); this.readyState = 0; this.enviados = []; sockets.push(this); setImmediate(() => { this.readyState = 1; this.emit('open'); }); }
  send(t) { this.enviados.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  receber(m) { this.emit('message', JSON.stringify(m)); }
}
definirSocketPadrao(() => new SocketFalso());
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function montar() {
  sockets.length = 0;
  const c = new Controle({ armazem: armazemNaMemoria(), buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: { esperar: () => espera(1) } });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null;
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', catalogoBolas: [{ id: 4, nome: 'Ultra Ball', priceGold: 300 }], estado: { cheio: true, level: 100, gold: 1_000_000, orbs: 500, balls: { 4: 10 } } });
  return { c, ws };
}

test('mercado: leitura só pede market.itens; item observado abaixo do alvo vira aviso', async () => {
  const { c, ws } = await montar();
  await c.mercado.salvarConfig({ ativo: true, aCadaMin: 10, observados: [{ itemId: 70070, nome: 'Golden Potion', alvoGold: 900 }] });
  await c.mercado.rodada();
  assert.deepEqual(ws.enviados.at(-1), { t: 'market.itens' });
  ws.receber({ t: 'market', aba: 'itens', resumo: { 70070: { anuncios: 3, minGold: 850, minOrb: null } }, medias: {} });
  const e = c.mercado.estado();
  assert.equal(e.observados[0].abaixo, true);
  const avisos = [];
  c.on('aviso', (a) => avisos.push(a));
  await c.rodadaAvisos();
  assert.ok(avisos.some((a) => a.tipo === 'mercado' && /Golden Potion/.test(a.titulo)));
  assert.ok(!ws.enviados.some((m) => /comprar/i.test(m.t)), 'ler o mercado nunca compra');
  c.encerrar();
});

test('compras: lote só com cotação + toque; Gemas desligadas por padrão; sem autorização o Guardião segura', async () => {
  const { c, ws } = await montar();
  // Mandar a compra direto (sem o toque que autoriza) é recusado pelo Guardião.
  const direto = c.hub.comando('Ana', { t: 'market.comprarLote', tipo: 'item', itemId: 70070, moeda: 'gold', qtd: 10, precoMax: 900, totalMax: 9000 });
  assert.equal(direto.ok, false);
  assert.equal((await c.mercado.cotar('Ana', { itemId: 70070, moeda: 'orb', qtd: 5 })).ok, false, 'Gemas desligadas');
  const cot = c.mercado.cotar('Ana', { itemId: 70070, moeda: 'gold', qtd: 10 });
  await espera(1);
  const pedido = ws.enviados.at(-1);
  assert.equal(pedido.t, 'market.cotarLote');
  ws.receber({ t: 'market', aba: 'cotacaoLote', seq: pedido.seq, itemId: 70070, moeda: 'gold', qtd: 10, total: 8600, precoMax: 880, vendedores: [{ vendedor: 'Outro', qtd: 10, preco: 860 }] });
  const r = await cot;
  assert.equal(r.ok, true);
  assert.equal(r.cotacao.total, 8600);
  const compra = c.mercado.comprarLote('Ana', r.cotacao.seq);
  assert.equal(compra.ok, true, compra.motivo);
  assert.equal(ws.enviados.at(-1).t, 'market.comprarLote');
  assert.equal(c.mercado.comprarLote('Ana', r.cotacao.seq).ok, false, 'a mesma cotação não compra duas vezes');
  c.encerrar();
});

test('loja de ouro com o toque e livro-caixa das vendas no Mercado', async () => {
  const { c, ws } = await montar();
  const r = c.mercado.comprarNaLoja('Ana', { kind: 'ball', id: 4, qtd: 100 });
  assert.equal(r.ok, true, r.motivo);
  assert.deepEqual(ws.enviados.at(-1), { t: 'shop.buy', kind: 'ball', id: 4, qty: 100 });
  assert.equal(c.mercado.comprarNaLoja('Ana', { kind: 'ball', id: 4, qtd: 100 }).ok, false, 'espera conferir a anterior');
  c.hub.emit('evento', { nick: 'Ana', evento: { k: 'marketVendido', valor: 5000, moeda: 'gold', descricao: 'Golden Potion' } });
  const ex = c.mercado.extrato('Ana', 7);
  assert.equal(ex.porMoeda.ouro.entradas, 5000);
  assert.equal(ex.porMoeda.ouro.saidas, 30_000);
  c.encerrar();
});
