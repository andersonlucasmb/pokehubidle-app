// 1.4: planejar nível, próxima hunt, pontos das lives por dia e metas, avisos por conta e a imagem dos avisos.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle } from '../nucleo/app/controle.js';
import { CHAVE_PONTOS, LivesDoApp } from '../nucleo/app/lives.js';
import { imagemDoAviso } from '../nucleo/app/imagem-aviso.js';
import { EnvioDiscord } from '../nucleo/discord.js';
import { EnvioTelegram } from '../nucleo/telegram.js';

const sockets = [];
class SocketFalso extends Emissor {
  constructor() { super(); this.readyState = 0; this.enviados = []; sockets.push(this); setImmediate(() => { this.readyState = 1; this.emit('open'); }); }
  send(t) { this.enviados.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  receber(m) { this.emit('message', JSON.stringify(m)); }
}
definirSocketPadrao(() => new SocketFalso());
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function montar() {
  sockets.length = 0;
  const c = new Controle({ armazem: armazemNaMemoria(), buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: { esperar: () => espera(1) } });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null;
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', hunts: [{ slug: 'rota-1', nome: 'Rota 1', nivel: 1, especies: [] }, { slug: 'lago', nome: 'Lago', nivel: 150, especies: [] }], estado: { cheio: true, level: 120, gold: 1_000, huntSlug: 'rota-1' } });
  await espera(5);
  return { c, ws };
}

test('Planejar nível responde sem ritmo medido e o cartão traz a próxima hunt, capturas e avisos por conta', async () => {
  const { c } = await montar();
  const p = c.extras.planejar('Ana', { alvoTreinador: 130 });
  assert.equal(p.ok, true);
  assert.equal(p.fonte, null);
  assert.deepEqual(c.extras.planejar('Zé').ok, false);
  c.extras.anotar({ tipo: 'conta', titulo: 'Ana: caiu', texto: 'teste', nick: 'Ana' });
  const [cartao] = c.cartoes();
  assert.equal(cartao.avisosNovos, 1);
  assert.deepEqual(cartao.capturas, { total: 0, shinies: 0, porH: null });
  c.extras.verConta('Ana');
  assert.equal(c.cartoes()[0].avisosNovos, 0);
  assert.equal(c.extras.atividade('Ana').lista.length, 1);
  c.encerrar();
});

test('Pontos das lives: soma as subidas do saldo por dia e canal, guarda a meta e anota o resgate', async () => {
  let saldo = '1000';
  let agora = Date.UTC(2026, 11, 15, 15);
  const ctl = new Emissor();
  Object.assign(ctl, {
    agora: () => agora, log: () => {}, armazem: armazemNaMemoria(), principal: () => 'Ana',
    hub: { sessoes: new Map([['Ana', { status: 'online', resumo: () => ({ nick: 'Ana', lives: { twitch: { aoVivo: [{ canal: 'canal1' }] } } }) }]]) },
  });
  const lives = new LivesDoApp(ctl, { plataforma: { abrir: async () => {}, fechar: async () => {}, ler: async () => ({ logado: true, saldo, bau: false }), entrar: async () => {} } });
  await lives.carregar();
  await lives.mudar({ ligado: true });
  for (const s of ['1000', '1250', '1400']) { saldo = s; agora += 61_000; await lives.rodada(); }
  const r = lives.pontos({ dias: 7 });
  assert.equal(r.total, 400);
  assert.equal(r.porCanal[0].canal, 'twitch:canal1');
  await lives.definirMeta('twitch:canal1', 5000);
  assert.equal(lives.pontos({ dias: 7 }).porCanal[0].meta.falta, 3600);
  saldo = '400'; agora += 61_000; await lives.rodada();
  assert.equal(lives.resumo().ultimoResgate.pts, 1000);
  assert.ok((await ctl.armazem.ler(CHAVE_PONTOS))?.texto.includes('twitch:canal1'));
});

test('Imagem do aviso: só com o catálogo do jogo, pelo número da Pokédex; Discord e Telegram mandam o endereço', async () => {
  const especies = new Map([[25, { pokeId: 25, name: 'Pikachu', looktype: 60025, lookShiny: 61025 }]]);
  const aviso = { tipo: 'shiny', titulo: 'Ana: shiny capturado!', texto: 'Pikachu shiny', imagem: { pokemon: [61025, 60025], nome: 'Pikachu' } };
  assert.equal(imagemDoAviso(aviso, null), null);
  assert.equal(imagemDoAviso(aviso, especies), 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/shiny/25.png');
  assert.equal(imagemDoAviso({ titulo: 'x', imagem: { item: 7 } }, especies), null);
  const chamadas = [];
  const fetch = async (url, op) => { chamadas.push({ url, corpo: JSON.parse(op.body) }); return { ok: true, status: 200 }; };
  await new EnvioDiscord({ fetch }).postar('https://discord.com/api/webhooks/12345/abcdefghijklmnopqrstuvwxyz', { embeds: [{ title: 't' }] }, 'https://raw.githubusercontent.com/x.png');
  assert.equal(chamadas[0].corpo.embeds[0].thumbnail.url, 'https://raw.githubusercontent.com/x.png');
  await new EnvioTelegram({ fetch }).postar({ token: '12345:abcdefghijklmnopqrstuvwxyz0123456', chat: '123', texto: 'oi', imagem: 'https://raw.githubusercontent.com/x.png' });
  assert.match(chamadas[1].url, /sendPhoto$/);
  assert.equal(chamadas[1].corpo.photo, 'https://raw.githubusercontent.com/x.png');
});

test('Ícones da telinha: a folha do jogo pelo índice, a reserva do PokeAPI e nada sem o catálogo', async () => {
  const { atlasDoJson, IconesDoApp } = await import('../nucleo/app/icones-app.js');
  assert.equal(atlasDoJson({ cell: 64, cols: 2, rows: 1, slots: {}, image: '/assets/../x.png' }), null);
  const a = atlasDoJson({ cell: 64, cols: 2, rows: 1, slots: { 60025: [1, 0] }, image: '/assets/site/assets/maps/marker-atlas.png?v=abc123' });
  assert.equal(a.imagem, 'https://pokeidle.io/assets/site/assets/maps/marker-atlas.png?v=abc123');
  const ctl = { caca: { jogo: { especies: new Map([[25, { pokeId: 25, name: 'Pikachu', looktype: 60025 }], [26, { pokeId: 26, name: 'Raichu', looktype: 60026 }]]) } } };
  const ic = new IconesDoApp(ctl);
  ic.atlas = a;
  assert.deepEqual(ic.desenhoDoNome('Pikachu'), { folha: { imagem: a.imagem, x: 1, y: 0, cell: 64, cols: 2, rows: 1 } });
  assert.match(ic.desenhoDoNome('raichu').reserva, /PokeAPI\/sprites\/master\/sprites\/pokemon\/26\.png$/);
  assert.equal(ic.desenhoDoNome('Missingno'), null);
  assert.equal(new IconesDoApp({ caca: {} }).desenhoDoNome('Pikachu'), null);
});
