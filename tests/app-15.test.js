// O app de celular (só farm, lives, reabastecer e Onde caçar) e as lives contadas pela fila do lado nativo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle, RODADAS, TIPOS_DO_APP } from '../nucleo/app/controle.js';
import { LivesDoApp } from '../nucleo/app/lives.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';

class SocketFalso extends Emissor {
  constructor() { super(); this.readyState = 0; setImmediate(() => { this.readyState = 1; this.emit('open'); }); }
  send() {}
  close() { this.readyState = 3; }
}
definirSocketPadrao(() => new SocketFalso());

test('2.0: o app só roda o que o celular usa (farm, lives, reabastecer, avisos e Termos)', async () => {
  assert.deepEqual([...RODADAS].sort(), ['Atividade', 'Avisos', 'Leituras do jogo', 'Lives', 'Online', 'Reabastecer', 'Volta à hunt']);
  for (const t of ['mercado', 'compra', 'venda', 'chocadeira', 'passe', 'voto', 'objetivos', 'melhorHunt']) assert.ok(!TIPOS_DO_APP.includes(t), t);
  const c = new Controle({ armazem: armazemNaMemoria(), buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }) });
  c.on('log', () => {});
  for (const k of ['mercado', 'pk', 'mais', 'galeria', 'vendaNpc', 'passeAuto', 'chocadeira']) assert.equal(c[k], undefined, k);
  const vezes = [];
  const relogio = { setInterval: (f, ms) => { vezes.push(ms); return vezes.length; }, clearInterval: () => {} };
  const d = new Controle({ armazem: armazemNaMemoria(), buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio });
  d.on('log', () => {});
  d.iniciar([]);
  assert.equal(vezes.length, RODADAS.length, 'um relógio por rodada, nada além');
  d.encerrar();
});

test('Lives no celular: a fila do lado nativo conta tudo o que foi lido com o app minimizado', async () => {
  let agora = Date.UTC(2026, 11, 15, 15);
  const fila = [];
  const ctl = new Emissor();
  Object.assign(ctl, {
    agora: () => agora, log: () => {}, armazem: armazemNaMemoria(), principal: () => 'Ana',
    hub: { sessoes: new Map([['Ana', { status: 'online', resumo: () => ({ nick: 'Ana', lives: { twitch: { aoVivo: [{ canal: 'canal1' }] } } }) }]]) },
  });
  let lidas = 0;
  const lives = new LivesDoApp(ctl, { plataforma: {
    abrir: async () => {}, fechar: async () => {}, entrar: async () => {},
    ler: async () => { lidas++; return null; },
    fila: async () => fila.splice(0),
  } });
  await lives.carregar();
  await lives.mudar({ ligado: true });
  const inicio = agora;
  // App minimizado por 5 min: o lado nativo leu 5 vezes; a tela só acorda no fim.
  for (let m = 1; m <= 5; m++) fila.push({ lugar: 0, plataforma: 'twitch', canal: 'canal1', em: inicio + m * 60_000, r: { logado: true, saldo: String(1000 + m * 50), bau: m === 3 } });
  agora = inicio + 6 * 60_000;
  await lives.rodada();
  assert.equal(lidas, 0, 'com a fila nativa, a tela não lê de novo');
  const r = lives.resumo().lugares[0];
  assert.equal(r.ganho, 200);
  assert.equal(r.baus, 1);
  assert.equal(lives.pontos({ dias: 7 }).total, 200);
});
