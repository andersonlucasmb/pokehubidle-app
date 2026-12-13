import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NOVIDADES, compararVersoes, novidadesAoAbrir } from '../nucleo/novidades.js';
import { limparTexto, montarRelatorio, nomeDoRelatorio, prefsSemSegredos } from '../nucleo/relatorio-erro.js';

test('Novidades: só depois de atualizar, só as versões novas, nunca na primeira instalação', () => {
  assert.equal(compararVersoes('1.10.0', '1.9.9'), 1);
  assert.equal(compararVersoes('v1.0.3', '1.0.3'), 0);
  assert.deepEqual(novidadesAoAbrir(null, '1.0.3'), { mostrar: [], gravar: '1.0.3' }, 'primeira instalação: grava e não mostra');
  assert.deepEqual(novidadesAoAbrir('1.0.3', '1.0.3'), { mostrar: [], gravar: null }, 'mesma versão: nada');
  assert.deepEqual(novidadesAoAbrir('1.0.4', '1.0.3').mostrar, [], 'voltou para uma mais velha: nada');
  const r = novidadesAoAbrir('1.0.1', '1.0.3');
  assert.deepEqual(r.mostrar.map((n) => n.versao), ['1.0.3', '1.0.2']);
  assert.equal(r.gravar, '1.0.3');
  assert.ok(NOVIDADES.every((n, i) => i === 0 || compararVersoes(NOVIDADES[i - 1].versao, n.versao) === 1), 'a mais nova no topo');
});

test('Relatório de erro: limpa token, webhook, e-mail, usuário do PC, parâmetros e nicks', () => {
  const t = limparTexto('PernasTortas: entrou; token=abc.def {"token":"xyz"} senha: 123 Bearer eyJabc https://discord.com/api/webhooks/1/ab C:\\Users\\ander\\AppData /home/ana/x a@b.com https://pokeidle.io/x?t=1 eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.abc segundaconta! PernasTortas2', ['PernasTortas', 'SegundaConta']);
  for (const fora of ['PernasTortas:', 'abc.def', 'xyz', '123', 'eyJabc', 'webhooks/1', 'ander', '/ana/', 'a@b.com', 't=1', 'eyJhbGci', 'segundaconta']) assert.ok(!t.includes(fora), `${fora} ficou: ${t}`);
  assert.match(t, /^Conta 1: entrou/);
  assert.match(t, /Conta 2!/);
  assert.match(t, /PernasTortas2/, 'nick dentro de outra palavra não é trocado');
  assert.match(t, /https:\/\/pokeidle\.io\/x\?\[removido\]/);
  assert.equal(limparTexto('2026-12-08T04:23:10.123Z Mercado: preços lidos (12 itens)'), '2026-12-08T04:23:10.123Z Mercado: preços lidos (12 itens)', 'linha comum fica igual');
});

test('Relatório de erro: preferências sem campos secretos e o texto completo', () => {
  const p = prefsSemSegredos({ idioma: 'pt', avisos: { discord: { ligado: true, webhook: 'https://discord.com/api/webhooks/1/x' } }, sessaoToken: 'abc', lives: ['patopapao2'], obs: 'conta PernasTortas' }, ['PernasTortas']);
  assert.equal(p.avisos.discord.webhook, '[removido]');
  assert.equal(p.sessaoToken, '[removido]');
  assert.equal(p.obs, 'conta Conta 1');
  assert.deepEqual(p.lives, ['patopapao2']);
  const txt = montarRelatorio({ versao: '1.0.3', modo: 'instalado', sistema: 'Windows_NT 10 x64', contas: [{ nick: 'PernasTortas', status: 'online', nivel: 849 }], prefs: { idioma: 'pt' }, registros: ['2026-12-08T04:00:00.000Z PernasTortas: voltou à hunt'], agora: 0 });
  assert.ok(!txt.includes('PernasTortas'));
  assert.match(txt, /Hub: 1\.0\.3 \(instalado\)/);
  assert.match(txt, /Conta 1: online · nível 849/);
  assert.match(txt, /Conta 1: voltou à hunt/);
  assert.equal(nomeDoRelatorio(new Date(2026, 11, 8, 1, 5)), 'relatorio-pokeidle-hub-20261208-0105.txt');
});
