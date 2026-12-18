import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limparPorDia, porDiaDoHistorico, pontosDeHoje, resumoDoPeriodo, somarGanho } from '../nucleo/pontos-dia.js';
import { anotarAtividade, naoVistos, normalizarAtividade } from '../nucleo/atividade.js';
import { AvisosDeEventos, avisoDeMensagem } from '../nucleo/avisos-eventos.js';
import { normalizarPrefs } from '../nucleo/avisos.js';

test('pontos por dia: soma, limpa, monta do histórico e resume o período', () => {
  const p = {};
  somarGanho(p, { dia: '2026-12-05', canal: 'twitch:rodil', pts: 50, bau: true });
  somarGanho(p, { dia: '2026-12-05', canal: 'twitch:rodil', pts: 10 });
  somarGanho(p, { dia: '2026-12-06', canal: 'kick:yetz', pts: 30 });
  somarGanho(p, { dia: '2026-12-06', canal: 'canal estranho', pts: 30 });
  somarGanho(p, { dia: '2026-12-06', canal: 'kick:yetz', pts: -5 });
  assert.deepEqual(p, { '2026-12-05': { 'twitch:rodil': [60, 1] }, '2026-12-06': { 'kick:yetz': [30, 0] } });
  const r = resumoDoPeriodo(p, { dias: 7, hoje: '2026-12-06' });
  assert.equal(r.dias.length, 7);
  assert.equal(r.total, 90);
  assert.equal(r.diasComPontos, 2);
  assert.equal(r.media, 45);
  assert.deepEqual(r.melhor, { dia: '2026-12-05', pts: 60 });
  assert.deepEqual(r.porCanal.map((c) => [c.nome, c.pts, c.baus]), [['rodil', 60, 1], ['yetz', 30, 0]]);
  assert.equal(resumoDoPeriodo(p, { dias: 7, hoje: '2026-12-06', plataforma: 'kick' }).total, 30);
  assert.deepEqual(pontosDeHoje(p, '2026-12-06'), { twitch: 0, kick: 30 });
  assert.deepEqual(Object.keys(limparPorDia({ ...p, '2026-01-01': { 'twitch:x': [5, 0] }, lixo: 1 }, '2026-12-06')), ['2026-12-05', '2026-12-06']);
  const t0 = new Date('2026-12-06T10:00:00').getTime();
  const h = porDiaDoHistorico({ 'twitch:rodil': [[t0, 100], [t0 + 60_000, 150], [t0 + 120_000, 20], [t0 + 180_000, 40], [t0 + 10 * 3_600_000, 9000]] });
  assert.deepEqual(h, { '2026-12-06': { 'twitch:rodil': [70, 0] } }, 'soma só subidas e ignora buraco de 10 h');
});

test('Atividade: guarda 60, junta repetido em 1 min e conta os não vistos', () => {
  let a = normalizarAtividade({ lista: [{ em: 1, titulo: 'x' }, { lixo: true }], vistoEm: 5 });
  assert.equal(a.lista.length, 1);
  a = anotarAtividade(a, { tipo: 'shiny', titulo: 'Shiny', texto: 't' }, 10);
  a = anotarAtividade(a, { tipo: 'shiny', titulo: 'Shiny', texto: 't' }, 20);
  assert.equal(a.lista.length, 2);
  assert.equal(naoVistos(a), 1);
  for (let i = 0; i < 80; i++) a = anotarAtividade(a, { titulo: `a${i}` }, 100 + i);
  assert.equal(a.lista.length, 60);
  assert.equal(a.lista[0].titulo, 'a79');
});

test('Avisos de venda e de mensagem (sem o conteúdo da mensagem)', () => {
  const a = new AvisosDeEventos().aoEvento('Ana', { k: 'marketVendido', descricao: 'Ultra Ball ×50', valor: 120, moeda: 'orb' });
  assert.equal(a.tipo, 'venda');
  assert.equal(a.moeda, 'gemas');
  assert.ok(a.texto.includes('120 gemas'));
  assert.equal(new AvisosDeEventos().aoEvento('Ana', { k: 'marketVendido', descricao: 'X', valor: 5000, moeda: 'gold' }).moeda, 'ouro');
  const m = avisoDeMensagem('Ana', { de: 'Bia', tipo: 'amigo' });
  assert.equal(m.tipo, 'mensagem');
  assert.ok(m.titulo.includes('Bia'));
  assert.ok(avisoDeMensagem('Ana', { de: 'Bia', desafio: true }).texto.includes('desafiou'));
  assert.equal(avisoDeMensagem('Ana', {}), null);
});

test('Preferências novas: Discord, venda, leveza e relatório com valores seguros', () => {
  const p = normalizarPrefs({ avisos: { vendaMoeda: 'gemas', discord: { ligado: true, tipos: { estoque: true, shiny: false } } }, leveza: { fps: 30, recarregarLivesH: 4 }, flutuante: { aberto: true, modo: 'faixa', x: 10.4, y: 'a' }, lateralAberta: false });
  assert.equal(p.avisos.vendaMoeda, 'gemas');
  assert.equal(p.avisos.discord.ligado, true);
  assert.equal(p.avisos.discord.tipos.estoque, true);
  assert.equal(p.avisos.discord.tipos.shiny, false);
  assert.equal(p.avisos.discord.tipos.venda, true, 'padrão');
  assert.deepEqual(p.leveza, { fps: 30, recarregarLivesH: 4 });
  assert.deepEqual(p.flutuante, { aberto: true, modo: 'faixa', x: 10, y: null, colunas: { shiny: true, raros: true, capturas: true, xp: true }, porArea: true });
  assert.equal(p.lateralAberta, false);
  const q = normalizarPrefs({ avisos: { vendaMoeda: 'x' }, leveza: { fps: 7, recarregarLivesH: 3 } });
  assert.equal(q.avisos.vendaMoeda, 'ambas');
  assert.deepEqual(q.leveza, { fps: 0, recarregarLivesH: 0 });
  assert.equal(q.avisos.discord.ligado, false);
  assert.equal(q.lateralAberta, null);
});
