import { test } from 'node:test';
import assert from 'node:assert/strict';
import { conferirMudanca, estadoAutomacoes, infoVip, limiarPct, pacoteAutoSet } from '../nucleo/automacoes.js';
import { Guardiao } from '../nucleo/guardiao.js';

const agora = Date.UTC(2026, 10, 30);

test('VIP: da loja (com data ou permanente) e do Passe', () => {
  assert.deepEqual(infoVip({ loja: { vip: true, vipAte: agora + 86_400_000 } }, agora), { ativo: true, ate: agora + 86_400_000, permanente: false, passe: null });
  assert.equal(infoVip({ loja: { vip: true, vipAte: Date.UTC(2999, 0, 1) } }, agora).permanente, true);
  assert.equal(infoVip({ loja: { vip: false, vipAte: agora - 1 } }, agora).ativo, false);
  assert.deepEqual(infoVip({ passe: { vipAte: agora + 5 } }, agora).passe, { ate: agora + 5 });
  assert.equal(infoVip(null, agora).ativo, false);
});

test('Automações: pacote igual ao da tela oficial e aceito pelo Guardião', () => {
  const auto = { autoBallSemParar: true, ballIds: [2, 4], potionIds: [200], hpLimiar: 0.3, autoPotion: true, sacrificio: { ate: 1 } };
  const p = pacoteAutoSet(auto, { ballIds: [2, 4, 1] });
  assert.deepEqual(p, { t: 'auto.set', autoBallSemParar: true, ballIds: [2, 4, 1], potionIds: [200], hpLimiar: 0.3, autoPotion: true, autoBallAteCapturar: false, autoRevive: false });
  assert.equal(p.sacrificio, undefined, 'só os campos do auto.set');
  const g = new Guardiao({ comandosPorMinuto: 100 });
  assert.equal(g.avaliar('a', p).ok, true);
  assert.equal(g.avaliar('a', { ...p, extra: 1 }).ok, false, 'campo fora da lista');
  assert.equal(g.avaliar('a', { ...p, hpLimiar: 5 }).ok, false);
  assert.equal(g.avaliar('a', { ...p, potionIds: ['x'] }).ok, false);
});

test('Automações: confere a mudança (VIP para a bola, ids do catálogo, limiar de 10 em 10)', () => {
  const validos = { bolas: new Set([1, 2, 4]), revives: new Set([300]), pocoes: new Set([200, 201]) };
  assert.equal(conferirMudanca({ autoBallSemParar: true }, { vip: false, validos }).ok, false, 'bola automática é do VIP');
  assert.deepEqual(conferirMudanca({ autoBallAteCapturar: true }, { vip: true, validos }), { ok: true, patch: { autoBallAteCapturar: true, autoBallSemParar: false } });
  assert.equal(conferirMudanca({ autoBallSemParar: false, autoBallAteCapturar: false }, { vip: false, validos }).ok, true, 'desligar não precisa de VIP');
  assert.equal(conferirMudanca({ ballIds: [9] }, { vip: true, validos }).ok, false, 'bola que não existe');
  assert.deepEqual(conferirMudanca({ potionIds: [201, 201, 200] }, { validos }).patch, { potionIds: [201, 200] });
  assert.equal(conferirMudanca({ hpLimiar: 0.35 }, { validos }).ok, false);
  assert.deepEqual(conferirMudanca({ hpLimiar: 0.5 }, { validos }).patch, { hpLimiar: 0.5 });
  assert.equal(conferirMudanca({ comprar: true }, { validos }).ok, false);
  assert.equal(conferirMudanca({ autoPotion: 'sim' }, { validos }).ok, false);
  assert.equal(limiarPct(undefined), 30);
  assert.equal(limiarPct(0.74), 70);
});

test('Automações: estado para a janela (modo da bola, quantidades, escolhidos primeiro)', () => {
  const conta = {
    loja: { vip: false }, balls: { 1: 100, 4: 0 }, items: { 201: 7, 300: 2 },
    automation: { autoBallSemParar: true, ballIds: [4], autoPotion: true, potionIds: [201], hpLimiar: 0.5, autoRevive: false, reviveIds: [] },
  };
  const itens = [
    { id: 200, name: 'Small Potion', category: 'heal', npcPrice: 50 }, { id: 201, name: 'Great Potion', category: 'heal', npcPrice: 200 },
    { id: 300, name: 'Revive', category: 'revive', npcPrice: 1000 }, { id: 9, name: 'Lixo', category: 'loot', npcPrice: 10 },
  ];
  const e = estadoAutomacoes(conta, { catalogoBolas: [{ id: 1, nome: 'Poke Ball', catchRate: 1 }, { id: 4, nome: 'Ultra Ball', catchRate: 2 }], itens, agora });
  assert.equal(e.bola.modo, 'desligada', 'sem VIP o jogo não arremessa');
  assert.equal(e.bola.salvaSemVip, true);
  assert.deepEqual(e.bolas.map((b) => [b.id, b.qtd, b.marcado]), [[1, 100, false], [4, 0, true]]);
  assert.deepEqual(e.pocao.itens.map((i) => i.id), [201, 200], 'escolhida primeiro');
  assert.equal(e.pocao.limiarPct, 50);
  assert.deepEqual(e.revive.itens.map((i) => [i.id, i.qtd]), [[300, 2]]);
});

test('Apoie: Pix copia e cola no padrão do BR Code (CRC certo, nome e cidade sem acento)', async () => {
  const { codigoPix, crc16, APOIO } = await import('../nucleo/pix.js');
  assert.equal(crc16('123456789'), '29B1', 'valor de conferência do CRC16-CCITT');
  const c = codigoPix();
  assert.ok(c.startsWith('000201'));
  assert.equal(APOIO.chave, 'andersonlucasmb@gmail.com');
  assert.ok(c.includes(`0014br.gov.bcb.pix0125${APOIO.chave}`), 'campo 01 com o tamanho do e-mail (25)');
  assert.ok(c.includes('5922ANDERSON LUCAS MOREIRA6007TIANGUA'));
  assert.equal(c.slice(-4), crc16(c.slice(0, -4)));
  assert.ok(codigoPix({ chave: APOIO.chave, nome: 'Ânderson', cidade: 'Tianguá' }).includes('5908ANDERSON6007TIANGUA'));
});
