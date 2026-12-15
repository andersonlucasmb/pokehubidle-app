// Ícone do aviso de shiny no Discord e no Telegram: o endereço do sprite público do PokeAPI (pelo número da
// Pokédex). O app não baixa nada: quem busca a imagem é o próprio Discord ou Telegram. Megas, formas especiais
// e itens ficam sem imagem (o PokeAPI numera essas de outro jeito, e um desenho errado é pior que nenhum).

import { caminhoDaReserva, dexValido, mapaDaReserva, reservaDoLooktype, urlDaReserva } from '../sprites-reserva.js';

let cache = { especies: null, mapa: null, porNome: null };
function mapas(especies) {
  if (cache.especies !== especies) {
    const porNome = new Map();
    for (const e of especies?.values?.() ?? []) {
      const nome = String(e?.name ?? '').toLowerCase();
      if (nome && dexValido(e?.pokeId) && !porNome.has(nome)) porNome.set(nome, Number(e.pokeId));
    }
    cache = { especies, mapa: especies ? mapaDaReserva(especies) : null, porNome };
  }
  return cache;
}

/** aviso.imagem = { pokemon: [looktypes], nome } → endereço https do sprite, ou null. */
export function imagemDoAviso(aviso, especies = null) {
  const p = aviso?.imagem;
  // Sem o catálogo do jogo não dá para saber o número da Pokédex com certeza: sem imagem.
  if (!especies || !p || (!Array.isArray(p.pokemon) && !p.nome)) return null;
  const { mapa, porNome } = mapas(especies);
  for (const lt of Array.isArray(p.pokemon) ? p.pokemon : []) {
    const r = reservaDoLooktype(lt, mapa);
    if (r) return urlDaReserva(caminhoDaReserva(r));
  }
  const dex = porNome?.get(String(p.nome ?? '').toLowerCase().replace(/^shiny\s+/, ''));
  return dex ? urlDaReserva(caminhoDaReserva({ dex, shiny: /shiny/i.test(String(aviso.titulo ?? '')) })) : null;
}
