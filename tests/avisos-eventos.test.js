import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AvisosDeEventos, avisoDeHuntMelhor, huntsLiberadas } from '../nucleo/avisos-eventos.js';

const MIN = 60_000;

test('shiny visto e capturado avisam; captura normal não', () => {
  const a = new AvisosDeEventos();
  assert.equal(a.aoEvento('T', { k: 'spawn', nome: 'Nincada' }, 0), null);
  const visto = a.aoEvento('T', { k: 'bola', shiny: true, ballId: 4 }, 1);
  assert.equal(visto.tipo, 'shiny');
  assert.match(visto.texto, /Nincada shiny/);
  assert.equal(a.aoEvento('T', { k: 'bola', shiny: false }, 2), null);
  const cap = a.aoEvento('T', { k: 'capturado', pokemon: { nome: 'Nincada', shiny: true, level: 500, quality: 1.71 } }, 3);
  assert.match(cap.texto, /nível 500, qualidade 1,71/);
  assert.equal(a.aoEvento('T', { k: 'capturado', pokemon: { nome: 'Nincada', shiny: false } }, 4), null);
});

test('drop raro avisa com o nome do catálogo; boss token e drop comum não', () => {
  const a = new AvisosDeEventos();
  assert.equal(a.aoEvento('T', { k: 'morte', quem: 'selvagem', drops: [{ itemId: 70000, qtd: 1 }, { itemId: 23, qtd: 1 }] }, 0), null);
  const d = a.aoEvento('T', { k: 'morte', quem: 'selvagem', nome: 'Nincada', drops: [{ itemId: 70012, qtd: 2 }] }, 1, (id) => (id === 70012 ? 'Shiny Stone Fragment' : null));
  assert.equal(d.tipo, 'drop');
  assert.equal(d.texto, 'Shiny Stone Fragment ×2, de Nincada.');
});

test('desmaio: avisa o primeiro e no máximo um a cada 10 min, com a contagem', () => {
  const a = new AvisosDeEventos();
  const morte = { k: 'morte', quem: 'jogador' };
  assert.equal(a.aoEvento('T', morte, 0).tipo, 'desmaio');
  assert.equal(a.aoEvento('T', morte, 2 * MIN), null);
  assert.equal(a.aoEvento('T', morte, 5 * MIN), null);
  const depois = a.aoEvento('T', morte, 10 * MIN);
  assert.match(depois.texto, /^4 desmaios nos últimos 10 min/);
  assert.equal(a.aoEvento('Outra', morte, 10 * MIN + 1).tipo, 'desmaio'); // por conta
});

test('hunt melhor: só quando a melhor acabou de liberar e rende 5% a mais', () => {
  const hunts = [{ slug: 'a', nivel: 800 }, { slug: 'b', nivel: 805 }, { slug: 'c', nivel: 810 }];
  assert.deepEqual(huntsLiberadas(hunts, 803, 805).map((h) => h.slug), ['b']);
  assert.deepEqual(huntsLiberadas(hunts, 805, 805), []);
  const novas = [{ slug: 'b' }];
  const consulta = (xpB, xpAtual = 100) => ({ linhas: [{ slug: 'b', nome: 'B', nivel: 805, xpH: xpB }, { slug: 'n', nome: 'Nincada', xpH: xpAtual }], atual: { slug: 'n', nome: 'Nincada', xpH: xpAtual } });
  const a = avisoDeHuntMelhor({ nick: 'T', consulta: consulta(120), novas });
  assert.match(a.texto, /^B \(nível 805\): \+20% de XP\/h que Nincada/);
  assert.equal(avisoDeHuntMelhor({ nick: 'T', consulta: consulta(103), novas }), null); // ganho pequeno
  assert.equal(avisoDeHuntMelhor({ nick: 'T', consulta: consulta(120), novas: [{ slug: 'x' }] }), null); // a melhor não é nova
  assert.equal(avisoDeHuntMelhor({ nick: 'T', consulta: { linhas: [], atual: null }, novas }), null);
});
