// 1.0: Parar tudo, Atividade, Planejar a ausência, hunt melhor e automações do jogo no miolo do app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle } from '../nucleo/app/controle.js';
import { CHAVE_ATIVIDADE, planoDaAusencia } from '../nucleo/app/extras.js';

const sockets = [];
class SocketFalso extends Emissor {
  constructor() {
    super();
    this.readyState = 0;
    this.enviados = [];
    sockets.push(this);
    setImmediate(() => { this.readyState = 1; this.emit('open'); });
  }
  send(t) { this.enviados.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  receber(m) { this.emit('message', JSON.stringify(m)); }
}
definirSocketPadrao(() => new SocketFalso());

const HUNTS = [
  { slug: 'rota-1', nome: 'Rota 1', nivel: 1, especies: [{ pokeId: 16, pontos: 1 }] },
  { slug: 'floresta', nome: 'Floresta', nivel: 50, especies: [{ pokeId: 10, pontos: 1 }] },
];
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));

async function montar({ armazem = armazemNaMemoria(), estado = {} } = {}) {
  sockets.length = 0;
  const c = new Controle({ armazem, buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: { esperar: () => espera(1) } });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null;
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', hunts: HUNTS, catalogoBolas: [{ id: 4, nome: 'Ultra Ball', priceGold: 300 }], estado: { cheio: true, level: 120, gold: 5_000_000, huntSlug: 'rota-1', items: { 200: 50 }, balls: { 4: 900 }, automation: { ballIds: [4], autoPotion: true, autoRevive: false }, ...estado } });
  return { c, ws, armazem };
}

test('Planejar a ausência: gasto em X horas, o que falta e o custo na loja', () => {
  const estoque = { bolas: [{ id: 4, nome: 'Ultra Ball', qtd: 900, gastoH: 120 }], pocoes: [{ id: 200, nome: 'Poção', qtd: 50, gastoH: 2 }], revives: [{ id: 205, nome: 'Revive', qtd: 5, gastoH: 0 }] };
  const custos = { linhas: [{ kind: 'ball', id: 4, preco: 300 }] };
  const r = planoDaAusencia(estoque, custos, 10);
  assert.equal(r.horas, 10);
  assert.deepEqual(r.linhas.map((l) => [l.nome, l.precisa, l.falta]), [['Ultra Ball', 1200, 300], ['Poção', 20, 0]]);
  assert.equal(r.custo, 300 * 300);
  assert.equal(planoDaAusencia(estoque, custos, 500).horas, 72, 'no máximo 72 h');
});

test('Parar tudo: nenhum comando sai, a rodada de ação nem roda, e Retomar libera', async () => {
  const { c, ws } = await montar();
  c.pararTudo();
  assert.equal(c.parado, true);
  const antes = ws.enviados.length;
  const r = c.hub.comando('Ana', { t: 'hunt.select', slug: 'floresta' });
  assert.equal(r.ok, false);
  assert.equal(ws.enviados.length, antes);
  let rodou = false;
  c.rodada('Reabastecer', () => { rodou = true; });
  assert.equal(rodou, false);
  c.liberar();
  assert.equal(c.parado, false);
  c.rodada('Reabastecer', () => { rodou = true; });
  assert.equal(rodou, true);
  c.encerrar();
});

test('Atividade: guarda os avisos com a conta, conta os novos e grava no armazém', async () => {
  const { c, armazem } = await montar();
  await c.mudarPrefs({ avisosLigado: false });
  c.avisar({ tipo: 'conta', titulo: 'Ana: caiu', texto: 'reconectando' });
  const a = c.extras.atividade();
  assert.equal(a.lista[0].nick, 'Ana', 'entra mesmo com o aviso no celular desligado');
  assert.equal(a.novos, 1);
  c.extras.marcarVista();
  assert.equal(c.extras.atividade().novos, 0);
  await c.extras.salvar();
  const gravado = JSON.parse((await armazem.ler(CHAVE_ATIVIDADE)).texto);
  assert.equal(gravado.lista[0].titulo, 'Ana: caiu');
  c.encerrar();
});

test('hunt melhor: 10%+ de XP/h marca no cartão e avisa uma vez; menos que isso não', async () => {
  const { c } = await montar();
  const avisos = [];
  c.on('aviso', (a) => avisos.push(a));
  let xp = 1150;
  c.caca.consultar = async () => ({ atual: { slug: 'rota-1', nome: 'Rota 1', xpH: 1000 }, linhas: [{ slug: 'floresta', nome: 'Floresta', nivel: 50, xpH: xp }] });
  const r = await c.extras.rodadaHuntMelhor();
  assert.equal(r.ganho, 15);
  assert.equal(c.cartoes()[0].huntMelhor.nome, 'Floresta');
  assert.equal(avisos.filter((a) => a.tipo === 'melhorHunt').length, 1);
  assert.equal(await c.extras.rodadaHuntMelhor(), null, 'a mesma conta só é conferida de novo em 30 min');
  c.extras.huntConferida.clear();
  xp = 1050;
  assert.equal(await c.extras.rodadaHuntMelhor(), null);
  assert.equal(c.cartoes()[0].huntMelhor, null);
  c.encerrar();
});

test('automações: bola automática sem VIP é recusada; poção manda o auto.set inteiro pelo Guardião', async () => {
  const { c, ws } = await montar();
  const semVip = await c.extras.mudarAutomacoes('Ana', { autoBallSemParar: true });
  assert.equal(semVip.ok, false);
  assert.match(semVip.motivo, /VIP/);
  const p = c.extras.mudarAutomacoes('Ana', { autoPotion: false });
  await espera(5);
  const enviado = ws.enviados.find((m) => m.t === 'auto.set');
  assert.ok(enviado, 'mandou o auto.set');
  assert.equal(enviado.autoPotion, false);
  assert.deepEqual(enviado.ballIds, [4], 'leva o conjunto inteiro, como a tela oficial');
  ws.receber({ t: 'estado', delta: 1, automation: { ...enviado, t: undefined } });
  const r = await p;
  assert.equal(r.ok, true);
  c.encerrar();
});
