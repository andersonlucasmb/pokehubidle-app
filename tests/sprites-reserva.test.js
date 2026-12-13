import { test } from 'node:test';
import assert from 'node:assert/strict';
import { caminhoDaReserva, ehPng, mapaDaReserva, reservaDoLooktype, urlDaReserva, CAMINHO_RESERVA } from '../nucleo/sprites-reserva.js';
import { normalizarPrefs } from '../nucleo/avisos.js';

test('reserva: caminho e endereço só do PokeAPI, só números da Pokédex', () => {
  assert.equal(caminhoDaReserva({ dex: 25 }), '/pokemon/25.png');
  assert.equal(caminhoDaReserva({ dex: 25, shiny: true }), '/pokemon/shiny/25.png');
  assert.equal(caminhoDaReserva({ dex: 0 }), null);
  assert.equal(caminhoDaReserva({ dex: 1026 }), null);
  assert.equal(caminhoDaReserva({ dex: '7.5' }), null);
  assert.equal(urlDaReserva('/pokemon/25.png'), 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png');
  assert.equal(urlDaReserva('/pokemon/shiny/1025.png'), 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/shiny/1025.png');
  for (const ruim of ['/pokemon/../x.png', '/pokemon/25.gif', '/pokemon/2000.png', '/pokemon/025.png', '/outra/25.png', '/pokemon/shiny/0.png', 'pokemon/25.png']) assert.equal(urlDaReserva(ruim), null, ruim);
  assert.ok(CAMINHO_RESERVA.test('/pokemon/shiny/9.png'));
});

test('reserva: aceita só PNG pequeno', () => {
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
  assert.ok(ehPng(png));
  assert.ok(!ehPng(Buffer.from('<html>erro</html>')));
  assert.ok(!ehPng(Buffer.concat([png, Buffer.alloc(300_000)])));
  assert.ok(!ehPng(null));
});

test('reserva: looktype -> número da Pokédex (normal, shiny, Outland, Orre; sem Mega)', () => {
  const especies = new Map([
    [6, { pokeId: 6, name: 'Charizard', looktype: 67, lookShiny: 70006 }],
    [25, { pokeId: 25, name: 'Pikachu', looktype: 60025, lookShiny: 70025 }],
    [2003, { pokeId: 2003, name: 'Brave Charizard', looktype: 92003 }],
    [13025, { pokeId: 13025, name: 'Pikachu', looktype: 93025 }],
    [10034, { pokeId: 10034, name: 'Mega Charizard X', looktype: 95034 }],
  ]);
  const m = mapaDaReserva(especies);
  assert.deepEqual(reservaDoLooktype(67, m), { dex: 6, shiny: false });
  assert.deepEqual(reservaDoLooktype(60006, m), { dex: 6, shiny: false });
  assert.deepEqual(reservaDoLooktype(70006, m), { dex: 6, shiny: true });
  assert.deepEqual(reservaDoLooktype(70025, m), { dex: 25, shiny: true });
  assert.deepEqual(reservaDoLooktype(92003, m), { dex: 6, shiny: false });
  assert.deepEqual(reservaDoLooktype(93025, m), { dex: 25, shiny: false });
  assert.equal(reservaDoLooktype(95034, m), null);
  // Sem o catálogo: o looktype normal ainda diz a espécie.
  assert.deepEqual(reservaDoLooktype(60150), { dex: 150, shiny: false });
  assert.equal(reservaDoLooktype(61026), null);
  assert.equal(reservaDoLooktype(1), null);
  assert.equal(reservaDoLooktype('x'), null);
});

test('reserva: ligada por padrão, desligável nas preferências', () => {
  assert.equal(normalizarPrefs({}).icones.reserva, true);
  assert.equal(normalizarPrefs({ icones: { reserva: false } }).icones.reserva, false);
});
