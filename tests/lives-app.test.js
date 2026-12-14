import assert from 'node:assert/strict';
import { test } from 'node:test';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { LivesDoApp, normalizarLives } from '../nucleo/app/lives.js';

function ctlFalso(aoVivo, status = 'online') {
  let t = 1_000_000;
  const logs = [];
  const sessao = { nick: 'Ana', status, resumo: () => ({ nick: 'Ana', lives: { twitch: { aoVivo: aoVivo.twitch }, kick: { aoVivo: aoVivo.kick } } }) };
  return {
    agora: () => t, avancar: (ms) => { t += ms; }, logs,
    log: (x) => logs.push(x), armazem: armazemNaMemoria(),
    hub: { sessoes: new Map([['Ana', sessao]]) }, sessao,
  };
}
function plataformaFalsa() {
  const abertos = new Map();
  const leituras = new Map();
  return {
    abertos, leituras,
    abrir: async (i, p, c, q) => { abertos.set(i, { p, c, q }); },
    fechar: async (i) => { abertos.delete(i); },
    ler: async (i) => leituras.get(i) ?? null,
    entrar: async () => {},
  };
}

test('lives: começa desligado; ligado abre a oficial ao vivo na Twitch e a Kick só depois da espera sorteada', async () => {
  const ctl = ctlFalso({ twitch: [{ canal: 'canalA' }, { canal: 'canalB' }], kick: [{ canal: 'kickA' }] });
  const p = plataformaFalsa();
  const l = new LivesDoApp(ctl, { plataforma: p, sortear: () => 0 });
  await l.carregar();
  await l.aplicar();
  assert.equal(p.abertos.size, 0, 'desligado não abre nada');
  await l.mudar({ ligado: true });
  assert.deepEqual(p.abertos.get(0), { p: 'twitch', c: 'canalA', q: '160p30' });
  assert.equal(p.abertos.has(1), false, 'lugar 2 da Twitch começa desligado');
  assert.equal(p.abertos.has(2), false, 'Kick espera');
  ctl.avancar(31_000);
  await l.aplicar();
  assert.deepEqual(p.abertos.get(2), { p: 'kick', c: 'kickA', q: '160p' });
});

test('lives: lê o saldo do chat, soma o ganho entre leituras exatas e conta o baú', async () => {
  const ctl = ctlFalso({ twitch: [{ canal: 'canalA' }], kick: [] });
  const p = plataformaFalsa();
  const l = new LivesDoApp(ctl, { plataforma: p });
  await l.mudar({ ligado: true });
  ctl.avancar(20_000);
  p.leituras.set(0, { saldo: '1.200', logado: true, bau: false });
  await l.rodada();
  ctl.avancar(60_000);
  p.leituras.set(0, { saldo: '1.260', logado: true, bau: true });
  await l.rodada();
  const r = l.resumo().lugares[0];
  assert.equal(r.canal, 'auto', 'a escolha continua automática');
  assert.equal(r.tocando, 'canalA');
  assert.equal(r.saldo, 1260);
  assert.equal(r.ganho, 60);
  assert.equal(r.baus, 1);
  ctl.avancar(60_000);
  p.leituras.set(0, { saldo: null, logado: false });
  await l.rodada();
  assert.match(l.resumo().lugares[0].problema, /entre na Twitch/);
});

test('lives: sem conta online fecha tudo; config inválida volta ao padrão', async () => {
  const ctl = ctlFalso({ twitch: [{ canal: 'canalA' }], kick: [] });
  const p = plataformaFalsa();
  const l = new LivesDoApp(ctl, { plataforma: p });
  await l.mudar({ ligado: true });
  assert.equal(p.abertos.size, 1);
  ctl.sessao.status = 'pausada';
  await l.aplicar();
  assert.equal(p.abertos.size, 0);
  const n = normalizarLives({ ligado: true, lugares: [{ canal: 'x y; drop' }, { canal: 'meuCanal', qualidade: '1080p' }] });
  assert.equal(n.lugares[0].canal, 'auto');
  assert.deepEqual([n.lugares[1].canal, n.lugares[1].qualidade], ['meuCanal', '160p']);
});
