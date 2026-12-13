import assert from 'node:assert/strict';
import { once } from 'node:events';
import { after, test } from 'node:test';
import { WebSocketServer } from 'ws';
import '../adaptadores/node/socket.js';
import { Sessao } from '../nucleo/sessao.js';

// Servidor falso que responde como o jogo.
function servidorFalso(comportamento) {
  const wss = new WebSocketServer({ port: 0 });
  const recebidas = [];
  wss.on('connection', (ws, req) => {
    ws.cabecalhos = req.headers;
    ws.on('message', (d) => {
      const m = JSON.parse(String(d));
      recebidas.push(m);
      comportamento(ws, m, req);
    });
  });
  const url = `ws://127.0.0.1:${wss.address().port}`;
  return { wss, url, recebidas };
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));
const rapido = { ping: 50, vigia: 20, semWelcome: 300, semWelcomeVivo: 150, semJogo: 200, escalaEspera: 0.01 };
const abertos = [];
after(() => { for (const w of abertos) w.close(); });

function novaSessao(url, extra = {}) {
  return new Sessao({ nick: 'Treinador', token: 'tok-1234567890abcdef', dispositivo: 'disp-12345678', url, tempos: rapido, ...extra });
}

test('manda hello igual à tela, recebe welcome e conta a batalha', async () => {
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') {
      ws.send(JSON.stringify({ t: 'welcome', estado: { cheio: true, huntSlug: 'rota-1', gold: 100, pokemons: [{ id: 1 }] } }));
      ws.send(JSON.stringify({ t: 'batalha', ev: [
        { k: 'spawn' },
        { k: 'morte', quem: 'selvagem', xpTreinador: 10, xpPokemon: 12, ouro: 5, drops: [{ itemId: 70000, qtd: 1 }] },
        { k: 'bola', ballId: 1, shiny: true },
        { k: 'capturado', pokemon: { shiny: true } },
        { k: 'morte', quem: 'jogador' },
      ] }));
      ws.send(JSON.stringify({ t: 'estado', estado: { gold: 150, pkMud: [{ id: 2 }] } }));
    }
  });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await once(s, 'welcome');
  await espera(60);
  const hello = srv.recebidas.find((m) => m.t === 'hello');
  assert.deepEqual(hello, { t: 'hello', nick: 'Treinador', token: 'tok-1234567890abcdef', delta: 1, dispositivo: 'disp-12345678' });
  assert.equal(s.status, 'online');
  const r = s.resumo();
  assert.equal(r.mapa, 'rota-1');
  assert.equal(r.ouro, 150);
  assert.equal(r.pokemonsNaConta, 2);
  assert.equal(r.metricas.abates, 1);
  assert.equal(r.metricas.xpTreinador, 10);
  assert.equal(r.metricas.xpPokemon, 12);
  assert.equal(r.metricas.ouro, 5);
  assert.equal(r.metricas.shiniesVistos, 1);
  assert.equal(r.metricas.shinies, 1);
  assert.equal(r.metricas.desmaios, 1);
  assert.equal(r.metricas.raros.bossTokens, 1);
  assert.equal(r.metricas.bolas[1], 1);
  assert.ok(!JSON.stringify(r).includes('tok-1234567890abcdef'), 'o resumo nunca leva o token');
  await espera(120);
  assert.ok(srv.recebidas.some((m) => m.t === 'ping'), 'manda ping');
  s.parar();
});

test('manda Origin do site no cabeçalho', async () => {
  let origem = null;
  const srv = servidorFalso(() => {});
  srv.wss.on('connection', (_ws, req) => { origem = req.headers.origin; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await espera(80);
  assert.equal(origem, 'https://pokeidle.io');
  s.parar();
});

test('guarda o token novo quando o servidor renova', async () => {
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') {
      ws.send(JSON.stringify({ t: 'welcome', estado: { cheio: true } }));
      ws.send(JSON.stringify({ t: 'sessao.renovada', token: 'tok-novo-000000000000' }));
    }
  });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  const [e] = await once(s, 'token');
  assert.equal(e.token, 'tok-novo-000000000000');
  assert.equal(s.token, 'tok-novo-000000000000');
  s.parar();
});

test('código 4001 pausa e não reconecta', async () => {
  let conexoes = 0;
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') ws.close(4001, 'substituido');
  });
  srv.wss.on('connection', () => { conexoes++; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await espera(200);
  assert.equal(s.status, 'aberta-em-outro-lugar');
  assert.equal(conexoes, 1);
  s.parar();
});

test('código 4003 para e avisa bloqueio', async () => {
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') ws.close(4003, 'provedor-banido');
  });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  const bloqueio = once(s, 'bloqueio');
  s.iniciar();
  const [e] = await bloqueio;
  assert.equal(e.razao, 'provedor-banido');
  assert.equal(s.status, 'bloqueada');
  s.parar();
});

test('alerta de rede cheia não reconecta', async () => {
  let conexoes = 0;
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') ws.send(JSON.stringify({ t: 'erro', chave: 'login.limiteOnlineIp' }));
  });
  srv.wss.on('connection', () => { conexoes++; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await espera(250);
  assert.equal(s.status, 'rede-cheia');
  assert.equal(conexoes, 1);
  s.parar();
});

test('queda comum reconecta sozinho', async () => {
  let conexoes = 0;
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') {
      if (conexoes === 1) ws.close(1011);
      else ws.send(JSON.stringify({ t: 'welcome', estado: { cheio: true } }));
    }
  });
  srv.wss.on('connection', () => { conexoes++; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await once(s, 'welcome');
  assert.equal(conexoes, 2);
  assert.equal(s.quedas, 1);
  assert.equal(s.status, 'online');
  s.parar();
});

test('vigia derruba e reconecta quando o jogo para de mandar mensagem', async () => {
  let conexoes = 0;
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') ws.send(JSON.stringify({ t: 'welcome', estado: { cheio: true } }));
    // depois do welcome, silêncio (pong não conta como jogo)
    if (m.t === 'ping') ws.send(JSON.stringify({ t: 'pong' }));
  });
  srv.wss.on('connection', () => { conexoes++; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await espera(600);
  assert.ok(conexoes >= 2, `reconectou (${conexoes} conexões)`);
  s.parar();
});

test('pausar fecha sem reconectar e retomar volta', async () => {
  let conexoes = 0;
  const srv = servidorFalso((ws, m) => {
    if (m.t === 'hello') ws.send(JSON.stringify({ t: 'welcome', estado: { cheio: true } }));
  });
  srv.wss.on('connection', () => { conexoes++; });
  abertos.push(srv.wss);
  const s = novaSessao(srv.url);
  s.iniciar();
  await once(s, 'welcome');
  s.pausar();
  await espera(150);
  assert.equal(s.status, 'pausada');
  assert.equal(conexoes, 1);
  s.retomar();
  await once(s, 'welcome');
  assert.equal(conexoes, 2);
  s.parar();
});
