// O miolo do app (nucleo/app/controle.js) testado no Node, com conexões de mentira no lugar do jogo.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { CHAVES, Controle } from '../nucleo/app/controle.js';

// Socket de mentira: guarda o que o app manda e deixa o teste responder como o jogo.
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
  { slug: 'vulcao', nome: 'Vulcão', nivel: 500, especies: [{ pokeId: 58, pontos: 1 }] },
];
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const semEspera = { esperar: () => espera(1) };

async function montar({ armazem = armazemNaMemoria(), estado = {} } = {}) {
  sockets.length = 0;
  const c = new Controle({ armazem, buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: semEspera });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null; // sem baixar o jogo nos testes
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', hunts: HUNTS, estado: { cheio: true, level: 120, gold: 5_000_000, orbs: 40, diamonds: 3, huntSlug: 'rota-1', items: { 200: 50 }, balls: { 4: 900 }, ...estado } });
  return { c, ws };
}

test('controle: cartão da conta com nível, hunt pelo nome, moedas e reabastecer', async () => {
  const { c } = await montar();
  const [cartao] = c.cartoes();
  assert.equal(cartao.nick, 'Ana');
  assert.equal(cartao.status, 'online');
  assert.equal(cartao.nivel, 120);
  assert.deepEqual(cartao.hunt, { slug: 'rota-1', nome: 'Rota 1' });
  assert.equal(cartao.ouro, 5_000_000);
  assert.equal(cartao.reabLigado, false);
  c.encerrar();
});

test('controle: lista de hunts marca as liberadas pelo nível do treinador e a atual', async () => {
  const { c } = await montar();
  const hunts = c.huntsDaConta('Ana');
  assert.deepEqual(hunts.map((h) => [h.slug, h.liberada, h.atual]), [['rota-1', true, true], ['floresta', true, false], ['vulcao', false, false]]);
  c.encerrar();
});

test('controle: trocar de hunt manda hunt.select e confere no estado; bloqueada e recusada não saem', async () => {
  const { c, ws } = await montar();
  assert.equal((await c.trocarHunt('Ana', 'vulcao')).ok, false, 'nível baixo');
  assert.equal((await c.trocarHunt('Ana', 'inventada')).ok, false, 'hunt fora da lista');
  const indo = c.trocarHunt('Ana', 'floresta');
  await espera(5);
  assert.deepEqual(ws.enviados.at(-1), { t: 'hunt.select', slug: 'floresta' });
  ws.receber({ t: 'estado', estado: { delta: 1, huntSlug: 'floresta' } });
  assert.equal((await indo).ok, true);
  const recusada = c.trocarHunt('Ana', 'rota-1');
  await espera(5);
  ws.receber({ t: 'erro', chave: 'hunt.travada', msg: 'Em combate' });
  const r = await recusada;
  assert.equal(r.ok, false);
  assert.match(r.motivo, /Em combate/);
  c.encerrar();
});

test('controle: reabastecer compra pela regra, guarda o gasto e confirma pelo estoque', async () => {
  const armazem = armazemNaMemoria();
  await armazem.gravar(CHAVES.reab, JSON.stringify({ config: { ativo: true, contas: ['Ana'], ouroMaxPorDia: 40_000_000, reservaOuro: 1_000_000, regras: [{ kind: 'ball', id: 4, nome: 'Ultra Ball', ligado: true, abaixoDe: 5000, comprar: 9999 }] } }));
  const { c, ws } = await montar({ armazem });
  c.caca.catalogos = () => ({ catalogoBolas: [{ id: 4, nome: 'Ultra Ball', priceGold: 300 }], itens: {} });
  await c.rodadaReabastecer();
  const compra = ws.enviados.find((m) => m.t === 'shop.buy');
  assert.ok(compra, 'mandou a compra');
  assert.equal(compra.kind, 'ball');
  assert.equal(compra.id, 4);
  assert.ok(c.gastoHoje('Ana') > 0);
  assert.equal(c.reab.historico[0].confirmado, null);
  ws.receber({ t: 'estado', estado: { delta: 1, balls: { 4: 900 + compra.qty } } });
  await c.rodadaReabastecer();
  assert.equal(c.reab.historico[0].confirmado, true);
  const guardado = JSON.parse((await armazem.ler(CHAVES.reab)).texto);
  assert.equal(guardado.historico[0].confirmado, true);
  c.encerrar();
});

test('controle: avisos respeitam o tipo desligado e a conta fora do ar avisa', async () => {
  const { c, ws } = await montar();
  const avisos = [];
  c.on('aviso', (a) => avisos.push(a));
  c.informarVpn({ vpn: true, nomes: ['vpn'], motivos: ['O Android mostra uma VPN conectada'] });
  assert.match(avisos.at(-1).titulo, /VPN/);
  await c.mudarPrefs({ tipo: 'vpn', tipoLigado: false });
  c.vpn.avisadaEm = 0;
  c.informarVpn({ vpn: true, nomes: ['vpn'], motivos: ['x'] });
  assert.equal(avisos.length, 1, 'tipo desligado não avisa');
  ws.emit('close', 4001, '');
  await c.rodadaAvisos();
  assert.ok(avisos.some((a) => a.tipo === 'conta' && /aberta em outro lugar/.test(a.titulo)));
  c.encerrar();
});

test('controle: backup leva as preferências sem sessão; importa o reabastecer.json do hub do PC', async () => {
  const { c } = await montar();
  const backup = c.exportar();
  assert.doesNotMatch(backup, /tk|token|dispositivo/);
  const doHub = JSON.stringify({
    config: { ativo: true, contas: ['PernasTortas', 'JoelhoPodre'], ouroMaxPorDia: 40_000_000, reservaOuro: 1_000_000, regras: [{ kind: 'item', id: 70070, nome: 'Golden Potion', ligado: true, abaixoDe: 100, comprar: 9999 }] },
    gasto: {}, historico: [],
  });
  const r = await c.importar(doHub);
  assert.equal(r.ok, true);
  assert.deepEqual(c.reab.config.contas, ['PernasTortas', 'JoelhoPodre']);
  assert.equal(c.reab.config.regras[0].nome, 'Golden Potion');
  const prefsDoHub = JSON.stringify({ avisos: { ligado: true, tipos: { shiny: false } }, voltaHunt: { ligado: false } });
  assert.equal((await c.importar(prefsDoHub)).ok, true);
  assert.equal(c.prefs.avisos.tipos.shiny, false);
  assert.equal(c.prefs.voltaHunt.ligado, false);
  assert.equal((await c.importar(JSON.stringify({ contas: [{ nick: 'x', token: 'y' }] }))).ok, false, 'arquivo com sessão é recusado');
  assert.equal((await c.importar('não é json')).ok, false);
  c.encerrar();
});

test('controle: shiny capturado entra na galeria e é guardado; aba Jogo mostra o passe da conta', async () => {
  const armazem = armazemNaMemoria();
  const { c, ws } = await montar({ armazem, estado: { passe: { degrau: 3, ultimo: 0 } } });
  ws.receber({ t: 'batalha', eventos: [{ k: 'capturado', pokemon: { shiny: true, nome: 'Pidgey', level: 12 } }] });
  ws.receber({ t: 'evento', evento: { k: 'capturado', pokemon: { shiny: true, nome: 'Pidgey', level: 12 } } });
  c.hub.emit('evento', { nick: 'Ana', evento: { k: 'capturado', pokemon: { shiny: true, nome: 'Rattata', level: 5 } } });
  const lista = c.listaDaGaleria({ nick: 'Ana' });
  assert.ok(lista.itens.some((x) => x.nome === 'Rattata' && x.tipo === 'shiny' && x.hunt === 'Rota 1'));
  await c.salvarGaleria();
  assert.match((await armazem.ler(CHAVES.galeria)).texto, /Rattata/);
  const [q] = c.quadroDoJogo();
  assert.equal(q.nick, 'Ana');
  assert.ok(q.passe && Number.isFinite(q.passe.degrau));
  c.encerrar();
});

test('controle: resgate do Passe vira aviso; leituras pedem a Torre só como consulta', async () => {
  const { c, ws } = await montar();
  const avisos = [];
  c.on('aviso', (a) => avisos.push(a));
  c.hub.emit('passe', { nick: 'Ana', resgate: { degrau: 4, premios: [] } });
  assert.match(avisos.at(-1).titulo, /Dia 4 resgatado/);
  await c.rodadaLeiturasDoJogo();
  assert.deepEqual(ws.enviados.at(-1), { t: 'torre.info' });
  assert.ok(!ws.enviados.some((m) => /torre\.(entrar|iniciar|subir)/.test(m.t)), 'nunca entra na Torre');
  c.encerrar();
});

test('controle: backup leva chocadeira e passe; resgate do Passe começa desligado', async () => {
  const { c } = await montar();
  assert.equal(c.prefs.passe.ligado, false);
  await c.mudarPrefs({ passe: true, chocadeira: false });
  const b = JSON.parse(c.exportar());
  assert.deepEqual([b.passe.ligado, b.chocadeira.ligado], [true, false]);
  await c.importar(JSON.stringify({ chocadeira: { ligado: true }, passe: { ligado: false } }));
  assert.deepEqual([c.prefs.passe.ligado, c.prefs.chocadeira.ligado], [false, true]);
  c.encerrar();
});
