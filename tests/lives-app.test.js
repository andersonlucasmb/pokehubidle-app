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

test('2.1: lives em outra conta, cada uma no próprio login, sem repetir canal; parada depois de 15 min', async () => {
  const ctl = ctlFalso({ twitch: [{ canal: 'canalA' }, { canal: 'canalB' }], kick: [] });
  const bia = { nick: 'Bia', status: 'online', resumo: () => ({ nick: 'Bia' }) };
  ctl.hub.sessoes.set('Bia', bia);
  ctl.principal = () => 'Ana';
  const p = plataformaFalsa();
  const abertura = new Map();
  p.abrir = async (i, pl, c, q, perfil) => { p.abertos.set(i, { p: pl, c, q }); abertura.set(i, perfil ?? null); };
  p.perfis = async () => ({ suportado: true });
  const l = new LivesDoApp(ctl, { plataforma: p, sortear: () => 0 });
  await l.carregar();
  await l.mudar({ ligado: true, lugar: 1, canal: 'auto' });
  assert.equal(p.abertos.get(0).c, 'canalA');
  assert.equal(p.abertos.get(1).c, 'canalB');
  // Liga as lives na Bia e põe o lugar 2 nela: abre no perfil dela, sem repetir o canal do lugar 1.
  await l.mudar({ conta: 'Bia', contaLigada: true });
  await l.mudar({ lugar: 1, dono: 'Bia' });
  assert.equal(abertura.get(1), 'Bia');
  assert.equal(abertura.get(0), null);
  assert.notEqual(p.abertos.get(0).c, p.abertos.get(1).c, 'um canal não fica em duas contas');
  // Sub da Bia em canalA: o canal fica com ela.
  await l.marcarSub('twitch', 'canalA', true, 'Bia');
  await l.aplicar();
  assert.equal(p.abertos.get(1).c, 'canalA');
  assert.equal(p.abertos.get(0).c, 'canalB');
  const r = l.resumo();
  assert.equal(r.contas.find((c) => c.nick === 'Bia').ligada, true);
  assert.equal(r.contando, 2);
  ctl.avancar(16 * 60_000);
  const r2 = l.resumo();
  assert.equal(r2.contando, 0, 'sem ponto em 15 min: paradas');
  assert.ok(r2.lugares[0].parada);
  // Celular sem perfis: tudo volta para a principal.
  const l2 = new LivesDoApp(ctl, { plataforma: { ...plataformaFalsa(), perfis: async () => ({ suportado: false }) }, sortear: () => 0 });
  await l2.carregar();
  assert.equal(l2.config.contas.Bia, true, 'a escolha fica guardada');
  assert.equal(await l2.perfisSuportados(), false);
});
