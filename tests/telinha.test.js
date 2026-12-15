// Telinha da conta: o alvo de agora, as últimas lutas (no máximo 12) e o brilho do shiny.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_FEED, Telinhas, linhaDoEvento, resumirEvento } from '../nucleo/app/telinha.js';

test('telinha: spawn vira alvo, abate entra no topo com XP e ouro, item raro marcado', () => {
  const t = new Telinhas();
  t.anotar('Ana', { k: 'spawn', nome: 'Pidgey' }, 1);
  assert.equal(t.de('Ana').alvo, 'Pidgey');
  t.anotar('Ana', { k: 'morte', quem: 'selvagem', nome: 'Pidgey', xpTreinador: 1310, ouro: 98, drops: [{ itemId: 70011 }] }, 2);
  const [l] = t.de('Ana').feed;
  assert.equal(l.classe, 'abate');
  assert.deepEqual(l.mais, { xp: 1310, ouro: 98, raro: true });
  assert.equal(t.de('Bia').feed.length, 0, 'cada conta tem a sua');
});

test('telinha: shiny capturado brilha; desmaio do seu pokémon aparece; eventos sem linha não entram', () => {
  const t = new Telinhas();
  assert.equal(t.anotar('Ana', { k: 'capturado', pokemon: { nome: 'Abra', level: 9, shiny: true } }, 5).brilhou, true);
  assert.equal(t.de('Ana').brilhoEm, 5);
  t.anotar('Ana', { k: 'morte', quem: 'meu' }, 6);
  assert.equal(t.de('Ana').feed[0].classe, 'desmaio');
  assert.equal(t.anotar('Ana', { k: 'bola', shiny: false }, 7).mudou, false);
  assert.equal(t.anotar('Ana', { k: 'qualquer' }, 8).mudou, false);
  assert.equal(resumirEvento(null), null);
  assert.equal(linhaDoEvento({ tipo: 'nivel', nivel: 50 }).texto, 'Subiu para o nível 50');
});

test('telinha: guarda só as últimas lutas', () => {
  const t = new Telinhas();
  for (let i = 0; i < 30; i++) t.anotar('Ana', { k: 'morte', quem: 'selvagem', nome: `P${i}` }, i);
  assert.equal(t.de('Ana').feed.length, MAX_FEED);
  assert.equal(t.de('Ana').feed[0].pk, 'P29');
});
