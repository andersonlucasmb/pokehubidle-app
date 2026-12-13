// A ponte do Android testada no Node, com um plugin nativo de mentira no lugar do Capacitor.
import assert from 'node:assert/strict';
import { test } from 'node:test';

function ponteFalsa() {
  const chamadas = [];
  const ouvintes = {};
  const cofre = new Map();
  const plugin = {
    addListener: (ev, fn) => { (ouvintes[ev] ??= []).push(fn); return { remove() {} }; },
    abrir: async (a) => { chamadas.push(['abrir', a]); },
    enviar: async (a) => { chamadas.push(['enviar', a]); return { ok: true }; },
    fechar: async (a) => { chamadas.push(['fechar', a]); },
    cofreGuardar: async ({ chave, valor }) => { cofre.set(chave, valor); },
    cofreLer: async ({ chave }) => ({ valor: cofre.get(chave) ?? null }),
    cofreApagar: async ({ chave }) => { cofre.delete(chave); },
    cofreChaves: async () => ({ chaves: [...cofre.keys()].sort() }),
  };
  const disparar = (e) => { for (const fn of ouvintes.conexao ?? []) fn(e); };
  return { plugin, chamadas, disparar, cofre };
}

const falsa = ponteFalsa();
globalThis.Capacitor = { Plugins: { PokeHub: falsa.plugin } };
const { registrarConexao, cofre } = await import('../adaptadores/android/plataforma.js');
const { Sessao } = await import('../nucleo/sessao.js');
registrarConexao();

const espera = () => new Promise((r) => setImmediate(r));

test('Android: a sessão abre pela ponte nativa com Origin, User-Agent e o ping de 25 s do lado nativo', async () => {
  falsa.chamadas.length = 0;
  const s = new Sessao({ nick: 'Ana', token: 'tk', dispositivo: 'dv', userAgent: 'UA-teste', tempos: { ping: 0 } });
  const status = [];
  s.on('status', (e) => status.push(e.status));
  s.iniciar();
  await espera();
  const [, abrir] = falsa.chamadas.find((c) => c[0] === 'abrir');
  assert.equal(abrir.url, 'wss://pokeidle.io');
  assert.equal(abrir.origem, 'https://pokeidle.io');
  assert.equal(abrir.userAgent, 'UA-teste');
  assert.equal(abrir.pingMs, 25_000);
  assert.deepEqual(JSON.parse(abrir.pingTexto), { t: 'ping' });
  assert.equal(s.timers.ping, undefined, 'com ping 0 a tela não manda ping');

  falsa.disparar({ id: abrir.id, tipo: 'aberto' });
  const hello = JSON.parse(falsa.chamadas.find((c) => c[0] === 'enviar')[1].texto);
  assert.equal(hello.t, 'hello');
  assert.equal(hello.nick, 'Ana');

  falsa.disparar({ id: abrir.id, tipo: 'mensagem', texto: JSON.stringify({ t: 'welcome', estado: { cheio: true, level: 7 } }) });
  assert.equal(s.status, 'online');
  assert.equal(s.resumo().nivel, 7);

  falsa.disparar({ id: abrir.id, tipo: 'fechado', codigo: 4001, razao: '' });
  assert.equal(s.status, 'aberta-em-outro-lugar');
  assert.deepEqual(status, ['conectando', 'online', 'aberta-em-outro-lugar']);
  s.parar();
});

test('Android: queda comum reconecta; pausar fecha pela ponte sem reconectar', async () => {
  falsa.chamadas.length = 0;
  const s = new Sessao({ nick: 'Bia', token: 'tk', dispositivo: 'dv', tempos: { ping: 0, escalaEspera: 0 }, aleatorio: () => 0 });
  s.iniciar();
  await espera();
  const id1 = falsa.chamadas.find((c) => c[0] === 'abrir')[1].id;
  falsa.disparar({ id: id1, tipo: 'aberto' });
  falsa.disparar({ id: id1, tipo: 'erro', erro: 'SocketTimeoutException' });
  falsa.disparar({ id: id1, tipo: 'fechado', codigo: 1006, razao: 'SocketTimeoutException' });
  assert.equal(s.status, 'reconectando');
  s.pausar('pausada por você');
  assert.equal(s.status, 'pausada');
  s.parar();
});

test('Android: o cofre guarda as contas e devolve na ordem em que entraram', async () => {
  await cofre.guardarConta({ nick: 'Zeca', token: 't1', dispositivo: 'd', desde: 2 });
  await cofre.guardarConta({ nick: 'Ana Maria', token: 't2', dispositivo: 'd', desde: 1 });
  falsa.cofre.set('conta/quebrada', '{não é json');
  falsa.cofre.set('outra/coisa', '{}');
  const contas = await cofre.contas();
  assert.deepEqual(contas.map((c) => c.nick), ['Ana Maria', 'Zeca']);
  await cofre.apagarConta('Ana Maria');
  assert.deepEqual((await cofre.contas()).map((c) => c.nick), ['Zeca']);
});
