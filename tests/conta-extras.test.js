import assert from 'node:assert/strict';
import { test } from 'node:test';
import { bonusDeXp, inventario, mapaDeQuantidades, resumoOnline, somarOnline, xpDetalhado } from '../nucleo/conta-extras.js';
import { metricasNovas, ritmo } from '../nucleo/metricas.js';
import { chanceDeCaptura, prepararCaptura } from '../nucleo/hunt/motor.js';

test('estoque: bolas e poções com nome, gasto por hora e quanto dura', () => {
  const conta = { balls: { 1: 10, 4: 1588 }, items: [{ id: 200, qtd: 3000 }, { id: 210, qtd: 5 }, { id: 999, qtd: 1 }], automation: { ballIds: [4] } };
  const catalogos = { catalogoBolas: [{ id: 1, nome: 'Poke Ball' }, { id: 4, nome: 'Ultra Ball' }], itens: { itensCompraveis: [{ id: 200, nome: 'Hyper Potion' }, { id: 210, nome: 'Revive' }, { id: 999, nome: 'Pedra' }] } };
  const metricas = { bolas: { 4: 1300 }, pocoes: { 200: 5000 }, revives: {} };
  const inv = inventario(conta, catalogos, metricas, 2);
  assert.equal(inv.bolas[0].nome, 'Ultra Ball');
  assert.equal(inv.bolas[0].marcada, true);
  assert.equal(inv.resumo.bolas.qtd, 1588, 'o resumo conta só as bolas do arremesso automático');
  assert.equal(inv.resumo.bolas.gastoH, 650);
  assert.ok(Math.abs(inv.resumo.bolas.horasRestantes - 1588 / 650) < 1e-9);
  assert.deepEqual(inv.pocoes.map((p) => p.nome), ['Hyper Potion']);
  assert.equal(inv.resumo.pocoes.gastoH, 2500);
  assert.deepEqual(inv.revives.map((p) => p.nome), ['Revive']);
  assert.equal(mapaDeQuantidades([{ itemId: 3, quantidade: 2 }]).get(3), 2);
});

test('bônus de XP: VIP, boost, lives e evento se multiplicam', () => {
  const agora = 1_000_000;
  const conta = {
    level: 100, loja: { vipAte: agora + 1, boosts: { xp: agora + 1 } }, guildBonusPct: 10,
    twitch: { pct: 15, bonus: { xp: agora + 1 } }, kick: { pct: 15, bonusAte: { xp: agora - 1 } },
    evento: { xpTreinadorPct: 20, xpPokemonPct: 20, terminaEm: agora + 1 },
  };
  const b = bonusDeXp(conta, { tiposBoost: [{ chave: 'xp', mult: 1.5 }] }, agora);
  assert.deepEqual(b.itens.map((i) => i.nome), ['VIP', 'XP Boost', 'Ranking da guild', 'Bônus Twitch', 'Evento']);
  assert.ok(Math.abs(b.treinador - 1.5 * 1.5 * 1.1 * 1.15 * 1.2) < 1e-9);
  assert.ok(Math.abs(b.pokemon - 1.5 * 1.1 * 1.15 * 1.2) < 1e-9, 'o XP Boost de treinador não vale para o pokémon');
  const d = xpDetalhado({ conta, metricas: { abates: 10, xpTreinador: 1000, xpPokemon: 800 }, horas: 1, xpBase: 50, bonus: b });
  assert.equal(d.medido.porAbateTreinador, 100);
  assert.equal(d.multMedido.treinador, 2);
});

test('horas online: soma por dia e resume hoje, 7 dias e total', () => {
  const reg = {};
  const dia = Date.UTC(2026, 10, 25, 15);
  somarOnline(reg, 'A', 3_600_000, dia);
  somarOnline(reg, 'A', 1_800_000, dia - 2 * 86_400_000);
  somarOnline(reg, 'A', 600_000, dia - 10 * 86_400_000);
  const r = resumoOnline(reg, 'A', 42, dia);
  assert.equal(r.hojeMs, 3_600_000);
  assert.equal(r.semanaMs, 5_400_000);
  assert.equal(r.totalMs, 6_000_000);
  assert.equal(r.sessaoMs, 42);
});

test('ritmo por hora divide pelo tempo ONLINE, não pelo relógio', () => {
  const m = metricasNovas(0);
  m.abates = 600;
  m.msOnline = 30 * 60_000; // 30 min online numa janela de 2 h
  assert.equal(ritmo(m, 2 * 3_600_000).abatesH, 1200);
  m.onlineDesde = 2 * 3_600_000 - 30 * 60_000; // e está online há mais 30 min
  assert.equal(ritmo(m, 2 * 3_600_000).abatesH, 600);
});

test('captura: degrau evolutivo, teto e boosts', () => {
  const mod = { capturaDegrau: {
    FATOR_CAPTURA_DO_DEGRAU: { 20: 2.8669, 40: 3.5745, 100: 4.4681 },
    capturaPeloDegrau: () => true,
    fatorDeCaptura: ({ tetoCaptura, porDegrau }) => porDegrau[tetoCaptura],
    chavesEmHunt: () => new Set(),
  } };
  const bolas = [{ id: 1, nome: 'Poke Ball', catchRate: 1, compravel: true }, { id: 4, nome: 'Ultra Ball', catchRate: 4, compravel: true }];
  const cap = prepararCaptura({ bolas, constantes: { captura: { base: 0.0075, piso: 0.003, teto: 0.1 } }, chanceShiny: 1 / 24000, conta: { balls: { 4: 5 }, automation: { ballIds: [4] } }, mod });
  assert.equal(cap.bola.nome, 'Ultra Ball');
  const p = chanceDeCaptura({ pokeId: 10, tetoCaptura: 20, priceNpc: 100 }, cap, mod);
  assert.ok(Math.abs(p - 0.0075 * (4 / 2.8669) * 1.4) < 1e-12);
  const comBoost = chanceDeCaptura({ pokeId: 10, tetoCaptura: 20 }, { ...cap, multCaptura: 100 }, mod);
  assert.equal(comBoost, 0.1, 'nunca passa do teto');
});

test('ritmo medido por hunt: conta só o tempo entre abates seguidos', async () => {
  const { Sessao } = await import('../nucleo/sessao.js');
  let t = 0;
  const s = new Sessao({ nick: 'a', token: 'x', agora: () => t, criarSocket: () => ({ on() {}, close() {} }) });
  s.conta = { huntSlug: 'nincada', activeId: 7 };
  for (let i = 0; i < 150; i++) { t += 5000; s.anotarAbate(t); }
  t += 10 * 60_000; // pausa longa: não conta
  for (let i = 0; i < 50; i++) { t += 5000; s.anotarAbate(t); }
  const r = s.ritmoMedido('nincada', 7);
  assert.equal(r.pronto, true);
  assert.equal(Math.round(r.abatesH), 720);
  assert.equal(s.ritmoMedido('outra', 7), null);
});
