// 1.3: Pokémon à venda, Precificar meus pokémon e Tendências de preço no miolo do app.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Emissor } from '../nucleo/emissor.js';
import { definirSocketPadrao } from '../nucleo/sessao.js';
import { armazemNaMemoria } from '../nucleo/armazem.js';
import { montarConfig } from '../nucleo/config-padrao.js';
import { Controle } from '../nucleo/app/controle.js';
import { CHAVES_PK } from '../nucleo/app/precos-pk.js';

const sockets = [];
class SocketFalso extends Emissor {
  constructor() { super(); this.readyState = 0; this.enviados = []; sockets.push(this); setImmediate(() => { this.readyState = 1; this.emit('open'); }); }
  send(t) { this.enviados.push(JSON.parse(t)); }
  close() { this.readyState = 3; }
  receber(m) { this.emit('message', JSON.stringify(m)); }
}
definirSocketPadrao(() => new SocketFalso());
const espera = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const DIA = 86_400_000;

// Um "jogo" mínimo: duas espécies (Abra evolui para Kadabra) e a nota do jogo simplificada.
const especies = new Map([[63, { pokeId: 63, name: 'Abra', evolvesToId: 64, evolveLevel: 16 }], [64, { pokeId: 64, name: 'Kadabra' }]]);
const mod = { nota: { notaDePokemon: (f, e) => (Number(f.nota) || 5) + (e.pokeId === 64 ? 1 : 0) } };

async function montar({ agora = Date.now() } = {}) {
  sockets.length = 0;
  const armazem = armazemNaMemoria();
  const c = new Controle({ armazem, buscar: async () => ({ ok: false, status: 404, text: async () => '' }), config: montarConfig({ tempos: { ping: 0 } }), relogio: { esperar: () => espera(1), agora: () => agora } });
  c.on('log', () => {});
  await c.carregar();
  c.caca.dadosDoJogo = async () => null;
  c.caca.jogo = { especies, mod };
  c.iniciar([{ nick: 'Ana', token: 'tk', dispositivo: 'dv' }]);
  await espera(5);
  const ws = sockets[0];
  ws.receber({ t: 'welcome', hunts: [{ slug: 'rota-1', nome: 'Rota 1', nivel: 1, especies: [] }], estado: { cheio: true, level: 120, gold: 50_000, diamonds: 4, huntSlug: 'rota-1', pokemons: [
    { id: 1, speciesId: 63, level: 60, nota: 7, shiny: false },
    { id: 2, speciesId: 63, level: 20, nota: 7 },
    { id: 3, speciesId: 63, level: 60, nota: 2 },
  ] } });
  await espera(5);
  return { c, ws, armazem };
}

const pedidos = (ws, t) => ws.enviados.filter((m) => m.t === t);

test('Sem "Ler os preços sozinho", nada sai para o jogo; ligado, lê a Tabela de Preços da espécie e guarda', async () => {
  const agora = Date.now();
  const { c, ws, armazem } = await montar({ agora });
  c.pk.pedirPrecos(63, false);
  c.pk.rodada();
  assert.equal(pedidos(ws, 'market.historicoGlobal').length, 0);
  c.mercado.config.ativo = true;
  c.pk.rodada();
  const [m] = pedidos(ws, 'market.historicoGlobal');
  assert.deepEqual({ busca: m.busca, tipo: m.tipo, pagina: m.pagina }, { busca: 'Abra', tipo: 'pokemon', pagina: 0 });
  const linhas = [1, 2, 3, 4].map((i) => ({ tipo: 'pokemon', moeda: 'gold', bruto: 1000 * i, em: agora - i * DIA, ficha: { speciesId: 63, level: 60, nota: 7 } }));
  ws.receber({ t: 'market', aba: 'historicoGlobal', seq: m.seq, pagina: 0, temMais: false, linhas });
  assert.equal(c.pk.cache['63:0'].amostras.length, 4);
  await c.pk.salvar();
  assert.ok((await armazem.ler(CHAVES_PK.precos))?.texto.includes('Abra'));
  const t = c.pk.tendencias('gold');
  assert.equal(t.linhas[0].nome, 'Abra');
  assert.equal(t.linhas[0].vendas, 4);
  c.encerrar();
});

test('Vitrine: lê com o filtro, mostra a nota na evolução final e o ganho; comprar só sai pela chamada (Guardião)', async () => {
  const agora = Date.now();
  const { c, ws } = await montar({ agora });
  assert.equal(c.pk.lerVitrine({}).ok, false);
  c.mercado.config.ativo = true;
  assert.equal(c.pk.lerVitrine({ moeda: 'gold', notaMin: '6' }).ok, true);
  const [listar] = pedidos(ws, 'market.listar');
  assert.equal(listar.moeda, 'gold');
  assert.equal(listar.notaMin, '6');
  ws.receber({ t: 'market', aba: 'vitrine', pagina: 0, total: 1, porPagina: 24, linhas: [{ tipo: 'pokemon', id: 900, preco: 500, moeda: 'gold', qtd: 1, vendedor: 'Outro', ficha: { speciesId: 63, level: 60, nota: 7 } }] });
  c.pk.cache['63:0'] = { em: agora, nome: 'Abra', amostras: [1, 2, 3, 4, 5].map((i) => ({ em: agora - i * DIA, preco: 2000, moeda: 'gold', nota: 7, nivel: 60 })) };
  const v = c.pk.vitrine();
  assert.equal(v.lista.length, 1);
  assert.equal(v.lista[0].final.nome, 'Kadabra');
  assert.ok(v.lista[0].ganho > 0, 'revender pela média dá lucro');
  assert.equal(pedidos(ws, 'market.comprar').length, 0, 'ler a vitrine nunca compra');
  const r = c.pk.comprarAnuncio('Ana', 900);
  assert.equal(r.ok, true, r.motivo);
  const [compra] = pedidos(ws, 'market.comprar');
  assert.deepEqual({ id: compra.id, preco: compra.preco, moeda: compra.moeda, qtd: compra.qtd }, { id: 900, preco: 500, moeda: 'gold', qtd: 1 });
  c.encerrar();
});

test('Comprar da vitrine: recusa sem saldo, em gemas desligadas e anúncio da própria conta', async () => {
  const { c, ws } = await montar();
  c.mercado.config.ativo = true;
  c.pk.lerVitrine({});
  ws.receber({ t: 'market', aba: 'vitrine', pagina: 0, total: 3, porPagina: 24, linhas: [
    { tipo: 'pokemon', id: 1, preco: 999_999, moeda: 'gold', vendedor: 'X', ficha: { speciesId: 63, level: 60, nota: 7 } },
    { tipo: 'pokemon', id: 2, preco: 10, moeda: 'orb', vendedor: 'X', ficha: { speciesId: 63, level: 60, nota: 7 } },
    { tipo: 'pokemon', id: 3, preco: 10, moeda: 'gold', vendedor: 'Ana', ficha: { speciesId: 63, level: 60, nota: 7 } },
  ] });
  assert.match(c.pk.comprarAnuncio('Ana', 1).motivo, /saldo insuficiente/);
  assert.match(c.pk.comprarAnuncio('Ana', 2).motivo, /Gemas desligada/);
  assert.match(c.pk.comprarAnuncio('Ana', 3).motivo, /mesma conta/);
  assert.equal(pedidos(ws, 'market.comprar').length, 0);
  c.encerrar();
});

test('Precificar meus pokémon: só nível 50+ e nota 3,5+, com preço sugerido e o que você recebe', async () => {
  const agora = Date.now();
  const { c } = await montar({ agora });
  c.mercado.config.ativo = true;
  const antes = c.pk.precificarConta('Ana');
  assert.equal(antes.total, 1);
  assert.deepEqual({ nivel: antes.fora.nivel, nota: antes.fora.nota }, { nivel: 1, nota: 1 });
  assert.equal(antes.linhas[0].gold, null);
  assert.ok(c.pk.fila.length + (c.pk.emAndamento ? 1 : 0) >= 1, 'pediu o preço da espécie');
  c.pk.cache['63:0'] = { em: agora, nome: 'Abra', amostras: [1, 2, 3, 4, 5, 6].map((i) => ({ em: agora - i * DIA, preco: 1000 + i * 100, moeda: 'gold', nota: 7, nivel: 60 })) };
  const r = c.pk.precificarConta('Ana');
  const g = r.linhas[0].gold;
  assert.ok(g.valor > 0 && g.sugestao.sugerido.preco > 0);
  assert.ok(g.sugestao.sugerido.liquido <= g.sugestao.sugerido.preco, 'a taxa do jogo sai do que você recebe');
  c.encerrar();
});
