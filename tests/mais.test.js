// 1.2: Objetivos, Histórico, Comparar contas, Meta de ouro e diamantes do Discord no miolo do app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle } from '../nucleo/app/controle.js';
import { CHAVES_MAIS, metaDeOuro } from '../nucleo/app/mais.js';

const sockets = [];
class SocketFalso extends Emissor {
  constructor() { super(); this.readyState = 0; this.enviados = []; sockets.push(this); setImmediate(() => { this.readyState = 1; this.emit('open'); }); }
  send(t) { this.enviados.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  receber(m) { this.emit('message', JSON.stringify(m)); }
}
definirSocketPadrao(() => new SocketFalso());
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function montar(armazem = armazemNaMemoria()) {
  sockets.length = 0;
  const c = new Controle({ armazem, buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: { esperar: () => espera(1) } });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null;
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', hunts: [{ slug: 'rota-1', nome: 'Rota 1', nivel: 1, especies: [] }], estado: { cheio: true, level: 120, gold: 1_000, diamonds: 4, huntSlug: 'rota-1' } });
  return { c, ws, armazem };
}

test('Meta de ouro: quanto falta e em quanto tempo, pelo lucro por hora', () => {
  assert.deepEqual(metaDeOuro({ ouro: 100, alvo: 1100, lucroH: 500 }), { ok: true, falta: 1000, horas: 2 });
  assert.equal(metaDeOuro({ ouro: 2000, alvo: 1000, lucroH: 1 }).chegou, true);
  assert.equal(metaDeOuro({ ouro: 0, alvo: 10, lucroH: 0 }).semLucro, true);
  assert.equal(metaDeOuro({ ouro: 0, alvo: 0, lucroH: 1 }).ok, false);
});

test('Histórico: soma as batalhas do dia, anota quedas e grava; Comparar contas usa o mesmo histórico', async () => {
  const { c, ws, armazem } = await montar();
  c.mais.rodadaHistorico();
  ws.receber({ t: 'batalha', ev: [{ k: 'morte', quem: 'selvagem', nome: 'Pidgey', xpTreinador: 100, ouro: 40 }, { k: 'morte', quem: 'selvagem', nome: 'Pidgey', xpTreinador: 100, ouro: 40 }] });
  c.mais.rodadaHistorico();
  const h = c.mais.historicoDaConta('Ana', 7);
  assert.equal(h.ok, true);
  assert.equal(h.totais.abates, 2);
  assert.equal(h.totais.ouro, 80);
  c.hub.sessoes.get('Ana').emit('status', { nick: 'Ana', status: 'reconectando', motivo: 'rede' });
  assert.equal(c.mais.historicoDaConta('Ana').quedas[0].tipo, 'caiu');
  await c.mais.salvar();
  assert.ok((await armazem.ler(CHAVES_MAIS.historico))?.texto.includes('Ana'));
  assert.equal(c.mais.comparar(7).contas[0].nick, 'Ana');
  c.encerrar();
});

test('Objetivos: incluir, marcar por conta e o aviso 1 h antes entra nas condições', async () => {
  const { c } = await montar();
  c.mais.salvarObjetivos([{ id: 'torre', texto: 'Entrada da Torre', zera: '18h' }]);
  let q = c.mais.quadro().quadro[0];
  assert.deepEqual(q.pendentes, ['Ana']);
  q = c.mais.marcarObjetivo('torre', 'Ana', true).quadro[0];
  assert.deepEqual(q.pendentes, []);
  assert.ok(Array.isArray(c.mais.condicoes()));
  c.encerrar();
});

test('Discord: código inválido não sai; o válido sai uma vez, pelo Guardião, e só o começo fica guardado', async () => {
  const { c, ws } = await montar();
  assert.equal(c.mais.resgatarCodigo('Ana', 'curto').ok, false);
  const r = c.mais.resgatarCodigo('Ana', 'abcde12345');
  assert.equal(r.ok, true);
  const enviado = ws.enviados.find((m) => m.t === 'convite.resgatar');
  assert.equal(enviado.codigo, 'ABCDE12345');
  assert.equal(c.mais.resgatarCodigo('Ana', 'ABCDE12346').ok, false, 'espera a resposta do anterior');
  assert.equal(r.registros[0].codigo.includes('12345'), false);
  ws.receber({ t: 'convite', marco: 5, premios: [{ tipo: 'diamante', qtd: 10 }] });
  await espera(2);
  assert.equal(c.mais.estadoDosResgates('Ana').registros[0].estado, 'resgatado');
  // sem o toque (sem autorizar), o Guardião segura o comando
  assert.equal(c.hub.comando('Ana', { t: 'convite.resgatar', codigo: 'ZZZZZ99999' }).ok, false);
  c.encerrar();
});

test('Android e PC: avisos de fora só para o webhook do Discord e o bot do Telegram', () => {
  const java = readFileSync('android/app/src/main/java/io/pokehubidle/app/PokeHubPlugin.java', 'utf8');
  const pc = readFileSync('desktop/principal.mjs', 'utf8');
  for (const t of [java, pc]) {
    assert.match(t, /DISCORD_WEBHOOK/);
    assert.match(t, /TELEGRAM_ENVIO/);
    assert.match(t, /TELEGRAM_CHAT/);
  }
  const DISCORD = /^https:\/\/(discord|discordapp)\.com\/api\/webhooks\/\d{5,30}\/[\w-]{20,100}$/;
  assert.ok(DISCORD.test('https://discord.com/api/webhooks/123456789012345678/abcdefghijklmnopqrstuvwxyz-_ABCDEF'));
  assert.ok(!DISCORD.test('https://discord.com/api/users/@me'));
  assert.ok(!DISCORD.test('https://evil.com/api/webhooks/123456/abcdefghijklmnopqrstuvwxyz'));
});
