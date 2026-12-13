import test from 'node:test';
import assert from 'node:assert/strict';
import { VendaNpcAuto, motivosEspecial, paraVender } from '../nucleo/venda-npc.js';
import { Guardiao } from '../nucleo/guardiao.js';

const pk = (id, extra = {}) => ({ id, speciesId: 16, nome: 'Pidgey', level: 30, potencia: 2, shiny: false, slot: null, nota: 2, ...extra });
const conta = (pokemons, travados = []) => ({ activeId: 1, pokemons, automation: { pokemonTravado: travados } });
const nota = (p) => p.nota ?? null;

test('Venda NPC: só Depot, fora da Coleção, sem especial e com nota abaixo do limite', () => {
  const c = conta([
    pk(1), // ativo
    pk(2, { slot: 1 }), // equipe
    pk(3, { starter: true }),
    pk(4), // na Coleção
    pk(5, { heldItemId: 900 }),
    pk(6, { shiny: true }),
    pk(7, { level: 101 }),
    pk(8, { potencia: 5 }),
    pk(9, { nota: 3.5 }), // no limite: não vende
    pk(10, { nota: null }), // sem nota: não vende
    pk(11, { tmAoe: true }),
    pk(12, { speciesId: 3006 }), // Mega
    pk(13), pk(14, { nota: 3.49 }),
  ], [4]);
  assert.deepEqual(paraVender(c, { nota }).map((x) => x.pk.id), [13, 14]);
  assert.deepEqual(paraVender(c, { nota, notaLimite: 6 }).map((x) => x.pk.id), [9, 13, 14]);
  assert.deepEqual(motivosEspecial(pk(1, { shiny: true, refino: { atk: 2 } })), ['shiny', 'refino']);
  const mod = { especiais: { motivosEspecial: () => [{ motivo: 'lendario' }] } };
  assert.equal(paraVender(conta([pk(20)]), { nota, mod }).length, 0, 'usa o módulo do jogo quando há');
});

test('Venda NPC: desligada não faz nada; ligada vende um por vez e espera sumir do Depot', () => {
  const v = new VendaNpcAuto({ intervaloMs: 0 });
  let c = conta([pk(13), pk(14)]);
  assert.equal(v.passo('A', c, { nota, agora: 1 }), null, 'desligada por padrão');
  const r = v.passo('A', c, { ligado: true, nota, agora: 10 });
  assert.deepEqual(r.enviar, { t: 'shop.sellPokemon', pokemonId: 13 });
  assert.equal(v.passo('A', c, { ligado: true, nota, agora: 20 }), null, 'esperando o jogo');
  c = conta([pk(14)]);
  assert.deepEqual(v.passo('A', c, { ligado: true, nota, agora: 30 }).enviar, { t: 'shop.sellPokemon', pokemonId: 14 });
  assert.equal(v.estado('A').vendidos, 1);
});

test('Venda NPC: 3 recusas param por 30 min; limite por hora', () => {
  const v = new VendaNpcAuto({ intervaloMs: 0, esperaMs: 10 });
  const c = conta([pk(13)]);
  const r = [100, 200, 300, 400].map((t) => v.passo('A', c, { ligado: true, nota, agora: t }));
  assert.ok(r[0].enviar && r[1].enviar && r[2].enviar);
  assert.ok(r[3].parou);
  const w = new VendaNpcAuto({ intervaloMs: 0, maxPorHora: 1 });
  assert.ok(w.passo('B', conta([pk(13), pk(14)]), { ligado: true, nota, agora: 1 }).enviar);
  assert.equal(w.passo('B', conta([pk(14)]), { ligado: true, nota, agora: 2 }), null, 'uma por hora');
});

test('Venda NPC: o Guardião deixa vender um por id e nunca o "Vender todo o Depot"', () => {
  const g = new Guardiao({ comandosPorMinuto: 100 });
  const ok = (m) => g.avaliar('Conta', m).ok;
  assert.equal(ok({ t: 'shop.sellPokemon', pokemonId: 123 }), true);
  assert.equal(ok({ t: 'shop.sellPokemon', pokemonId: 0 }), false);
  assert.equal(ok({ t: 'shop.sellPokemon', pokemonId: 1, extra: 1 }), false);
  assert.equal(ok({ t: 'shop.sellAllPokemons', ateId: 999 }), false);
});
