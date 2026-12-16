import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guardiao } from '../nucleo/guardiao.js';
import { RITMO_TWITCH_TEORICO, previsaoDeResgate } from '../nucleo/recompensas.js';
import { relogiosDaConta } from '../nucleo/relogios.js';

test('resgate: pronto, em quanto tempo e com o ritmo padrão da Twitch quando ainda não mediu', () => {
  const recompensas = [{ tipo: 'xp', custo: 3000 }, { tipo: 'shiny', custo: 10000 }];
  const r = previsaoDeResgate({ recompensas, saldo: 5000, pontosH: 500, plataforma: 'twitch', bonusAte: { xp: 2000 }, agora: 1000 });
  assert.equal(r[0].pronto, true);
  assert.equal(r[0].ativoAte, 2000);
  assert.equal(r[1].pronto, false);
  assert.equal(r[1].horas, 10);
  const semRitmo = previsaoDeResgate({ recompensas, saldo: 0, pontosH: null, plataforma: 'twitch' });
  assert.equal(semRitmo[0].horas, 3000 / RITMO_TWITCH_TEORICO);
  assert.equal(semRitmo[0].estimado, true);
  assert.equal(previsaoDeResgate({ recompensas, saldo: 0, pontosH: null, plataforma: 'kick' })[0].horas, 3000 / 120, 'Kick sem medida: 120/h da Wiki');
});

test('relógios: ovo pronto primeiro, depois o que acaba antes; vencido não entra', () => {
  const agora = 1_000_000;
  const conta = {
    chocadeira: { total: 3, ovos: [{ slot: 0, ovo: 'p3', inicio: 1, fim: agora - 1 }, { slot: 1, ovo: 'p4', inicio: 1, fim: agora + 7_200_000, luz: true }] },
    loja: { boosts: { xp: agora + 600_000, loot: agora - 5 }, vipAte: agora + 99_000_000 },
    guild: { boostAte: agora + 1_800_000 },
    diaSazonal: { tipo: 'ELECTRIC', fim: agora + 3_600_000 },
    boss: { vitorias: { mewtwo: 3 } },
  };
  const r = relogiosDaConta(conta, {}, agora);
  assert.equal(r[0].pronto, true);
  assert.equal(r[0].nome, 'Mystery Egg P3');
  assert.deepEqual(r.filter((x) => x.ate).map((x) => x.nome), ['Mystery Egg P3', 'XP Boost', 'Boost da Guild', 'Tipo do dia: ELECTRIC', 'Mystery Egg P4', 'VIP']);
  assert.ok(r.some((x) => x.nome === '1 slot livre'));
  assert.ok(!r.some((x) => x.nome === 'Loot Boost'), 'boost vencido não aparece');
  assert.ok(r.some((x) => x.grupo === 'Boss' && /mewtwo 3/.test(x.detalhe)));
});

test('Guardião: leitura do mercado sem campos extras e troca de hunt com slug válido', () => {
  const g = new Guardiao({ comandosPorMinuto: 50 });
  assert.equal(g.avaliar('a', { t: 'market.itens' }).ok, true);
  assert.equal(g.avaliar('a', { t: 'market.itens', comprar: 1 }).ok, false);
  assert.equal(g.avaliar('a', { t: 'market.comprar', id: 1 }).ok, false, 'comprar no mercado não está liberado');
  assert.equal(g.avaliar('a', { t: 'hunt.select', slug: 'nincada_hoenn' }).ok, true);
  assert.equal(g.avaliar('a', { t: 'hunt.select', slug: '../x' }).ok, false);
});
