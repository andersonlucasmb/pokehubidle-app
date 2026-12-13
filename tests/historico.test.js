import assert from 'node:assert/strict';
import { test } from 'node:test';
import { anotarDeltas, anotarStatus, deltaDasMetricas, normalizarHistorico, podarHistorico, quedasDaConta, resumoDoHistorico, somarDias } from '../nucleo/historico.js';
import { EnvioTelegram, chatDasAtualizacoes, chatValido, mascararToken, textoDoAviso, tokenValido } from '../nucleo/telegram.js';
import { EnvioDiscord } from '../nucleo/discord.js';

test('Histórico: soma o que entrou, por dia e por hunt, e resume o período', () => {
  let h = normalizarHistorico(null);
  assert.deepEqual(deltaDasMetricas(null, { abates: 10, xpTreinador: 500, ouro: 30 }).abates, 10, 'primeira leitura vale inteira');
  assert.equal(deltaDasMetricas({ abates: 10, xpTreinador: 500 }, { abates: 14, xpTreinador: 700 }).xpTr, 200);
  assert.equal(deltaDasMetricas({ abates: 10, xpTreinador: 500 }, { abates: 3, xpTreinador: 90 }).abates, 3, 'sessão recomeçou');
  h = anotarDeltas(h, { nick: 'A', dia: '2026-12-08', delta: { xpTr: 1000, ouro: 50, abates: 10, ms: 3_600_000 }, hunt: 'viridian' });
  h = anotarDeltas(h, { nick: 'A', dia: '2026-12-09', delta: { xpTr: 3000, ouro: 90, abates: 20, capturas: 2, ms: 1_800_000 }, hunt: 'viridian' });
  h = anotarDeltas(h, { nick: 'A', dia: '2026-12-09', delta: { xpTr: 400, abates: 4, ms: 600_000 }, hunt: 'mt-moon' });
  const r = resumoDoHistorico(h, 'A', { dias: 7, hoje: '2026-12-09' });
  assert.equal(r.dias.length, 7);
  assert.equal(r.dias[6].dia, '2026-12-09');
  assert.equal(r.totais.xpTr, 4400);
  assert.equal(r.diasAtivos, 2);
  assert.equal(r.mediaPorDia.xpTr, 2200);
  assert.deepEqual(r.hunts.map((x) => x.slug), ['viridian', 'mt-moon'], 'ordem pelo XP por hora');
  assert.equal(Math.round(r.hunts[0].xpH), Math.round(4000 / 1.5));
  assert.equal(r.hunts[1].xpH, 400 / (600_000 / 3_600_000));
  assert.equal(somarDias('2026-03-01', -1), '2026-02-28');
  const volta = normalizarHistorico(JSON.parse(JSON.stringify(h)));
  assert.equal(resumoDoHistorico(volta, 'A', { dias: 7, hoje: '2026-12-09' }).totais.xpTr, 4400, 'volta do disco');
  podarHistorico(h, '2027-06-01');
  assert.deepEqual(Object.keys(h.dias), [], 'mais de 90 dias sai');
});

test('Histórico: linha do tempo das quedas', () => {
  let h = normalizarHistorico(null);
  h = anotarStatus(h, { nick: 'A', de: undefined, para: 'online', em: 1 });
  h = anotarStatus(h, { nick: 'A', de: 'online', para: 'reconectando', motivo: 'nova tentativa em 2 s', em: 1000 });
  h = anotarStatus(h, { nick: 'A', de: 'reconectando', para: 'conectando', em: 3000 });
  h = anotarStatus(h, { nick: 'A', de: 'conectando', para: 'online', em: 5000 });
  h = anotarStatus(h, { nick: 'A', de: 'online', para: 'aberta-em-outro-lugar', motivo: 'navegador', em: 9000 });
  h = anotarStatus(h, { nick: 'A', de: 'online', para: 'pausada', em: 9500 });
  const q = quedasDaConta(h, 'A');
  assert.deepEqual(q.map((e) => e.tipo), ['aberta-em-outro-lugar', 'voltou', 'caiu']);
  assert.equal(q[1].ms, 4000);
});

test('Telegram: token, chat, texto e a fila (o token nunca vai para o registro)', async () => {
  const token = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawZ';
  assert.equal(tokenValido(token), true);
  assert.equal(tokenValido('abc'), false);
  assert.equal(chatValido('-1001234567890'), true);
  assert.equal(mascararToken(token), 'bot …6789');
  assert.equal(textoDoAviso({ titulo: 'A: shiny', texto: 'Rattata' }), 'A: shiny\nRattata');
  assert.deepEqual(chatDasAtualizacoes({ result: [{ message: { chat: { id: 111111, first_name: 'Ana' } } }, { message: { chat: { id: 222222, first_name: 'Bia' } } }] }), { id: '222222', nome: 'Bia' });
  const chamadas = [];
  const logs = [];
  const fetch = async (url, op) => { chamadas.push({ url, op }); return { ok: true, status: 200, json: async () => ({}) }; };
  const t = new EnvioTelegram({ fetch, log: (x) => logs.push(x), esperar: async () => {} });
  assert.equal(t.enviar(token, '222222', { titulo: 'A: drop', texto: 'Key' }), true);
  assert.equal(t.enviar(token, '222222', { titulo: 'A: shiny' }, Buffer.from([137, 80, 78, 71])), true);
  await new Promise((r) => setTimeout(r, 20));
  assert.match(chamadas[0].url, /sendMessage$/);
  assert.equal(JSON.parse(chamadas[0].op.body).chat_id, '222222');
  assert.match(chamadas[1].url, /sendPhoto$/);
  assert.ok(chamadas[1].op.body instanceof FormData);
  const ruim = new EnvioTelegram({ fetch: async () => { throw new Error(`falhou em https://api.telegram.org/bot${token}/sendMessage`); }, log: (x) => logs.push(x), esperar: async () => {} });
  ruim.enviar(token, '222222', { titulo: 'x' });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(logs.length && logs.every((l) => !l.includes(token)), 'erro sem o token');
});

test('Discord: com imagem vai em anexo, com o ícone no canto do aviso', async () => {
  const chamadas = [];
  const d = new EnvioDiscord({ fetch: async (url, op) => { chamadas.push(op); return { ok: true, status: 204 }; }, esperar: async () => {} });
  const url = 'https://discord.com/api/webhooks/123456789012/abcdefghijklmnopqrstuvwxyz0123';
  d.enviar(url, { tipo: 'shiny', titulo: 'A: shiny capturado!' }, Buffer.from([137, 80, 78, 71]));
  d.enviar(url, { tipo: 'conta', titulo: 'A: caiu' });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(chamadas[0].body instanceof FormData);
  const payload = JSON.parse(chamadas[0].body.get('payload_json'));
  assert.equal(payload.embeds[0].thumbnail.url, 'attachment://aviso.png');
  assert.ok(chamadas[0].body.get('files[0]'));
  assert.equal(typeof chamadas[1].body, 'string', 'sem imagem: JSON de sempre');
});
