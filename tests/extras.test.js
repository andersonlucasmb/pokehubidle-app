import assert from 'node:assert/strict';
import { test } from 'node:test';
import { limparPorDia, porDiaDoHistorico, pontosDeHoje, resumoDoPeriodo, somarGanho } from '../nucleo/pontos-dia.js';
import { condicoesDeObjetivos, marcar, normalizarObjetivos, periodo, quadroDeObjetivos } from '../nucleo/objetivos.js';
import { EnvioDiscord, mascararWebhook, mensagemDoAviso, webhookValido } from '../nucleo/discord.js';
import { anotarAtividade, naoVistos, normalizarAtividade } from '../nucleo/atividade.js';
import { cpuDoSistema, porParte } from '../nucleo/monitor.js';
import { condicoesDoVoto, lerVoto, precisaConsultarVoto, situacaoDoVoto } from '../nucleo/voto.js';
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

test('objetivos: períodos de Brasília, marcar por conta e aviso 1 h antes', () => {
  const t = Date.UTC(2026, 11, 7, 20, 30); // segunda, 17:30 em Brasília
  assert.equal(new Date(periodo('18h', t).fim).toISOString(), '2026-12-07T21:00:00.000Z');
  assert.equal(new Date(periodo('0h', t).fim).toISOString(), '2026-12-08T03:00:00.000Z');
  assert.equal(new Date(periodo('semana', t).inicio).toISOString(), '2026-12-07T03:00:00.000Z');
  assert.equal(new Date(periodo('semana', Date.UTC(2026, 11, 7, 2)).inicio).toISOString(), '2026-11-30T03:00:00.000Z', 'domingo à noite ainda é a semana anterior');
  let o = normalizarObjetivos({ itens: [{ id: 'a', texto: '  Passe  ', zera: '18h' }, { id: 'b', texto: '', zera: '0h' }, { id: '!!', texto: 'x' }], feitos: { a: { Ana: 'velho' }, z: {} } });
  assert.deepEqual(o.itens.map((i) => i.texto), ['Passe']);
  o = marcar(o, 'a', 'Ana', true, t);
  const q = quadroDeObjetivos(o, ['Ana', 'Bia'], t)[0];
  assert.deepEqual(q.pendentes, ['Bia']);
  const c = condicoesDeObjetivos(o, ['Ana', 'Bia'], t);
  assert.equal(c.length, 1);
  assert.equal(c[0].ativo, true, 'falta 30 min');
  assert.equal(condicoesDeObjetivos(o, ['Ana', 'Bia'], t - 2 * 3_600_000)[0].ativo, false);
  assert.equal(quadroDeObjetivos(o, ['Ana'], t + 3_600_000)[0].pendentes.length, 1, 'depois das 18:00 zera');
});

test('Discord: só aceita webhook do Discord, mascara e manda sem menções', async () => {
  const bom = 'https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz_ABC-123';
  assert.ok(webhookValido(bom));
  for (const ruim of ['http://discord.com/api/webhooks/1234567/aaaaaaaaaaaaaaaaaaaaaaaa', 'https://evil.com/api/webhooks/123456789/abcdefghijklmnopqrstuvwxyz', `${bom}?wait=1`, 'https://user:x@discord.com/api/webhooks/123456/abcdefghijklmnopqrstuv', 'lixo', null]) assert.equal(webhookValido(ruim), false, ruim);
  assert.equal(mascararWebhook(bom), 'webhook …5678');
  const m = mensagemDoAviso({ tipo: 'shiny', titulo: '@everyone shiny', texto: '**negrito**' });
  assert.deepEqual(m.allowed_mentions, { parse: [] });
  assert.ok(!m.embeds[0].title.includes('@everyone'));
  assert.equal(m.embeds[0].description, 'negrito');
  const enviados = [];
  let t = 0;
  const env = new EnvioDiscord({ fetch: async (url, o) => { enviados.push(JSON.parse(o.body)); return { ok: true, status: 204 }; }, agora: () => t, esperar: async (ms) => { t += ms; } });
  assert.equal(env.enviar('https://x.com/a', { titulo: 'a' }), false);
  env.enviar(bom, { tipo: 'drop', titulo: 'um' });
  env.enviar(bom, { tipo: 'drop', titulo: 'dois' });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(enviados.map((e) => e.embeds[0].title), ['um', 'dois']);
  assert.ok(t >= 2000, 'esperou o intervalo entre envios');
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

test('Monitor: memória e CPU por parte, e CPU do PC entre duas leituras', () => {
  const r = porParte([
    { pid: 1, memory: { workingSetSize: 200 * 1024 }, cpu: { percentCPUUsage: 40 } },
    { pid: 2, memory: { workingSetSize: 100 * 1024 }, cpu: { percentCPUUsage: 8 } },
    { pid: 3, memory: { workingSetSize: 50 * 1024 }, cpu: { percentCPUUsage: 4 } },
  ], new Map([[2, 'twitch'], [3, 'contas']]), { nucleos: 4 });
  assert.deepEqual(r.partes.hub, { mb: 200, cpu: 10 });
  assert.deepEqual(r.partes.twitch, { mb: 100, cpu: 2 });
  assert.equal(r.partes.kick.mb, 0);
  assert.deepEqual(r.total, { mb: 350, cpu: 13 });
  const c = (user, idle) => ({ times: { user, nice: 0, sys: 0, idle, irq: 0 } });
  assert.equal(cpuDoSistema([c(0, 0), c(0, 0)], [c(30, 70), c(10, 90)]), 20);
  assert.equal(cpuDoSistema(null, [c(1, 1)]), null);
});

test('Voto: lê a resposta, decide quando consultar e avisa quando libera', () => {
  const v = lerVoto({ ativo: true, esperaMs: 60_000, url: 'https://idlehub.exemplo/voto?n=1', identificador: 'Ana', votos: 9, diamantes: 4, votosPorDiamante: 2, noPar: 1 }, 1_000);
  assert.equal(v.prontoEm, 61_000);
  assert.equal(lerVoto({ url: 'javascript:alert(1)' }).url, null);
  assert.equal(precisaConsultarVoto(v, 2_000), false);
  assert.equal(precisaConsultarVoto(v, 1_000 + 5 * 60_000 + 1), true, 'a espera já acabou');
  assert.equal(situacaoDoVoto(v, 30_000).estado, 'esperando');
  assert.equal(situacaoDoVoto(v, 70_000).estado, 'pronto');
  assert.equal(situacaoDoVoto(v, 70_000).faltamVotos, 1);
  assert.deepEqual(condicoesDoVoto({ Ana: v }, 70_000).map((c) => [c.chave, c.ativo]), [['voto:Ana', true]]);
  assert.deepEqual(condicoesDoVoto({ Ana: { ...v, ativo: false } }, 70_000), []);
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
  assert.deepEqual(p.flutuante, { aberto: true, modo: 'faixa', x: 10, y: null });
  assert.equal(p.lateralAberta, false);
  const q = normalizarPrefs({ avisos: { vendaMoeda: 'x' }, leveza: { fps: 7, recarregarLivesH: 3 } });
  assert.equal(q.avisos.vendaMoeda, 'ambas');
  assert.deepEqual(q.leveza, { fps: 0, recarregarLivesH: 0 });
  assert.equal(q.avisos.discord.ligado, false);
  assert.equal(q.lateralAberta, null);
});
