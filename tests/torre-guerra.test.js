import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Guardiao } from '../nucleo/guardiao.js';
import { pacotesDoBonus, previsaoDeResgate } from '../nucleo/recompensas.js';
import { relogiosDaConta } from '../nucleo/relogios.js';
import { Sessao } from '../nucleo/sessao.js';
import {
  avisoDaGuerra, ehTorre, limparTorre, precisaLerTermos, precisaPedirGuerra, precisaPedirTorre, relogioDaTorre, resumoDaGuerra, termosPendentes,
} from '../nucleo/torre-guerra.js';
import { VoltaAposDesmaio as VoltaHunt } from '../nucleo/volta-hunt.js';

const agora = 1_800_000_000_000;

test('Torre: slug dos andares', () => {
  assert.equal(ehTorre('torre_001'), true);
  assert.equal(ehTorre('torre_100'), true);
  assert.equal(ehTorre('viridian-forest'), false);
  assert.equal(ehTorre('torre_1'), false);
  assert.equal(ehTorre(null), false);
});

test('Torre: resposta limpa e relógio da entrada do dia', () => {
  const t = limparTorre({ t: 'torre', info: { rotacao: 2, ligada: true, usadaHoje: false, ativa: false, proximaVirada: agora + 3_600_000, tokens: 12, recordeSemana: { andar: 34, posicao: 210 } } }, agora);
  assert.equal(t.tokens, 12);
  const r = relogioDaTorre(t, agora);
  assert.equal(r.nome, 'Torre: entrada disponível');
  assert.equal(r.pronto, true);
  assert.match(r.detalhe, /12 Boss Tokens/);
  assert.match(r.detalhe, /andar 34/);
  const usada = relogioDaTorre({ ...t, usadaHoje: true, hoje: { alvo: 30, andarMax: 27 } }, agora);
  assert.equal(usada.nome, 'Torre: entrada de hoje usada');
  assert.equal(usada.ate, agora + 3_600_000);
  assert.match(usada.detalhe, /andar 27/);
  assert.equal(relogioDaTorre({ ...t, usadaHoje: true }, agora + 3_600_001).nome, 'Torre: entrada disponível', 'depois da virada, volta a ficar disponível');
  assert.equal(relogioDaTorre({ ...t, ligada: false }, agora), null, 'Torre fechada: sem relógio');
  assert.equal(relogioDaTorre({ ...t, ativa: true }, agora).nome, 'Torre: subindo agora');
  assert.equal(limparTorre({ t: 'torre' }), null);
});

test('Torre: quando pedir de novo (10 min, ou logo após a virada)', () => {
  assert.equal(precisaPedirTorre(null, agora), true);
  const t = { em: agora, proximaVirada: agora + 3_600_000 };
  assert.equal(precisaPedirTorre(t, agora + 60_000), false);
  assert.equal(precisaPedirTorre(t, agora + 10 * 60_000), true);
  assert.equal(precisaPedirTorre({ em: agora, proximaVirada: agora + 1000 }, agora + 2000), true);
});

test('Torre entra no relógio da conta', () => {
  const torre = limparTorre({ info: { ligada: true, usadaHoje: false, tokens: 3, proximaVirada: agora + 1000 } }, agora);
  const r = relogiosDaConta({}, { torre }, agora);
  assert.equal(r[0].grupo, 'Torre');
  assert.equal(r[0].pronto, true);
});

test('Guerra: posição pela força, corte das 64 e a última guerra', () => {
  const registradas = Array.from({ length: 70 }, (_, i) => ({ id: i + 1, nome: `G${i + 1}`, gp: 100 - i, forca: 10_000 - i * 10 }));
  const pvp = { vagas: 64, registradas, minhaRegistrada: true, proximoEm: agora + 1000, ultima: { dia: '2026-12-04', placar: [{ id: 2, pos: 5 }], foraIds: [66] } };
  const dentro = resumoDaGuerra(pvp, 10, agora);
  assert.equal(dentro.posicao, 10);
  assert.equal(dentro.foraDoCorte, false);
  assert.equal(dentro.ultima.lutou, false);
  assert.equal(avisoDaGuerra(dentro), null);
  const fora = resumoDaGuerra(pvp, 66, agora);
  assert.equal(fora.posicao, 66);
  assert.equal(fora.foraDoCorte, true);
  assert.equal(fora.ultima.foraDoCorte, true);
  assert.match(avisoDaGuerra(fora), /66º de 70 inscritas, abaixo do corte das 64/);
  const lutou = resumoDaGuerra(pvp, 2, agora);
  assert.equal(lutou.ultima.lutou, true);
  assert.equal(lutou.ultima.pos, 5);
  // empate de força: mais GP primeiro, depois a guild mais antiga
  const empate = resumoDaGuerra({ vagas: 1, registradas: [{ id: 9, gp: 5, forca: 100 }, { id: 3, gp: 5, forca: 100 }, { id: 4, gp: 7, forca: 100 }] }, 3, agora);
  assert.equal(empate.posicao, 2);
  assert.equal(empate.foraDoCorte, true);
  assert.equal(resumoDaGuerra(pvp, null, agora), null, 'conta sem guild');
  assert.equal(precisaPedirGuerra(null, agora), true);
  assert.equal(precisaPedirGuerra({ em: agora }, agora + 60_000), false);
});

test('Termos: só avisa quando a versão aceita é diferente da atual', () => {
  assert.equal(termosPendentes('2026-10-12', '2026-12-03'), true);
  assert.equal(termosPendentes(null, '2026-12-03'), true, 'nunca aceitou');
  assert.equal(termosPendentes('2026-12-03', '2026-12-03'), false);
  assert.equal(termosPendentes(undefined, '2026-12-03'), false, 'ainda não lido');
  assert.equal(termosPendentes('2026-10-12', null), false, 'sem a versão do jogo');
  assert.equal(precisaLerTermos(null, agora), true);
  assert.equal(precisaLerTermos({ em: agora }, agora + 3_600_000), false);
});

test('Termos: lê /auth/conta só com o token e adota o token novo, como a tela oficial', async () => {
  const s = new Sessao({ nick: 'a', token: 'velho', criarSocket: () => ({ on() {}, close() {} }), agora: () => agora });
  const tokens = [];
  s.on('token', (e) => tokens.push(e.token));
  let pedido = null;
  const r = await s.lerTermos({ fetch: async (url, opcoes) => { pedido = { url, opcoes }; return { ok: true, json: async () => ({ termosVersao: '2026-10-12', tokenNovo: 'novo', nick: 'a' }) }; } });
  assert.equal(pedido.url, 'https://pokeidle.io/auth/conta');
  assert.equal(pedido.opcoes.method, 'POST');
  assert.deepEqual(JSON.parse(pedido.opcoes.body), { token: 'velho' });
  assert.equal(r.versao, '2026-10-12');
  assert.equal(s.token, 'novo');
  assert.deepEqual(tokens, ['novo']);
  assert.equal(s.resumo().termosVersao, '2026-10-12');
  assert.ok(!JSON.stringify(s.resumo()).includes('novo"'), 'o resumo nunca leva o token');
  const erro = await s.lerTermos({ fetch: async () => ({ ok: false, status: 401 }) });
  assert.equal(erro.versao, undefined);
  assert.equal(s.token, 'novo', 'erro não apaga o token');
});

test('Sessão: guarda a Torre e a Guerra das respostas e não mede ritmo na Torre', () => {
  const ws = { on() {}, close() {} };
  const s = new Sessao({ nick: 'a', token: 't', criarSocket: () => ws, agora: () => agora });
  s.ws = ws;
  s.conta = { huntSlug: 'torre_012', guild: { id: 7 } };
  s.aoMensagem(ws, JSON.stringify({ t: 'torre', info: { ligada: true, usadaHoje: true, tokens: 2, proximaVirada: agora + 5000 } }));
  assert.equal(s.resumo().torre.usadaHoje, true);
  s.aoMensagem(ws, JSON.stringify({ t: 'guild', pvp: { vagas: 64, registradas: [{ id: 7, forca: 10 }] } }));
  assert.equal(s.resumo().guerra.posicao, 1);
  s.aoMensagem(ws, JSON.stringify({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', xp: 100 }, { k: 'morte', quem: 'selvagem', xp: 100 }] }));
  assert.equal(s.porHunt.size, 0, 'abates na Torre não entram no ritmo das hunts');
  assert.equal(s.xpDaHuntAtual(), null);
});

test('Volta à hunt: nunca volta para a Torre e não mexe se a equipe cair lá dentro', () => {
  const v = new VoltaHunt();
  v.anotarEstado('a', { huntSlug: 'viridian-forest' });
  v.anotarEstado('a', { huntSlug: 'torre_005' });
  assert.equal(v.estado('a').ultimaHunt, 'viridian-forest', 'a Torre não vira a "última hunt"');
  v.anotarEvento('a', { k: 'centro', motivo: 'morte' }, agora);
  assert.equal(v.estado('a').fase, 'nada', 'caiu na Torre: o hub não volta');
  v.anotarEstado('a', { huntSlug: 'viridian-forest' });
  v.anotarEvento('a', { k: 'centro', motivo: 'morte' }, agora + 1000);
  assert.equal(v.estado('a').fase, 'esperandoJogo', 'fora da Torre continua igual');
});

test('Guardião: libera só as consultas da Torre e da Guerra', () => {
  const g = new Guardiao({ comandosPorMinuto: 100 });
  assert.equal(g.avaliar('a', { t: 'torre.info' }).ok, true);
  assert.equal(g.avaliar('a', { t: 'guild.pvp.info', forca: 1 }).ok, true);
  assert.equal(g.avaliar('a', { t: 'guild.pvp.info' }).ok, true);
  for (const m of [{ t: 'torre.entrar', alvo: 10 }, { t: 'torre.sair' }, { t: 'torre.escolher', opcao: 'cura' }, { t: 'torre.info', alvo: 10 }, { t: 'guild.pvp.registrar' }, { t: 'guild.pvp.info', forca: 2 }, { t: 'guild.escalacao.salvar' }]) {
    assert.equal(g.avaliar('a', m).ok, false, m.t);
  }
});

test('Pacotes de horas: custo vezes a quantidade e o maior que o saldo paga', () => {
  const p = pacotesDoBonus(3000, [1, 3, 5, 10, 3, 'x'], 16_000);
  assert.deepEqual(p.pacotes.map((x) => [x.vezes, x.custo, x.pronto]), [[3, 9000, true], [5, 15000, true], [10, 30000, false]]);
  assert.equal(p.maiorPronto.vezes, 5);
  assert.equal(pacotesDoBonus(3000, [], 99_999).maiorPronto, null);
  const r = previsaoDeResgate({ recompensas: [{ tipo: 'xp', custo: 3000 }], saldo: 10_000, pontosH: 300, pacotes: [3, 10] });
  assert.equal(r[0].pronto, true);
  assert.equal(r[0].maiorPronto.vezes, 3);
  assert.equal(r[0].pacotes.length, 2);
});

test('atualização: repositório do pacote e comparação de versões', async () => {
  const { repositorioDoGitHub, versaoMaior } = await import('../app/atualizacao.js').catch(() => ({}));
  if (!repositorioDoGitHub) return; // precisa do Electron para importar
  assert.equal(repositorioDoGitHub({ build: { publish: null } }), null);
  assert.equal(repositorioDoGitHub({ build: { publish: [{ provider: 'github', owner: 'a', repo: 'b' }] } }), 'a/b');
  assert.equal(versaoMaior('0.4.1', '0.4.0'), true);
  assert.equal(versaoMaior('0.10.0', '0.9.9'), true);
  assert.equal(versaoMaior('v0.4.0', '0.4.0'), false);
});

