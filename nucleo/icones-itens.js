// Como o cliente do jogo acha o ícone de um item (app.js 1.496): items-icons.json, o "icon" do items.json e do
// catálogo do welcome (itensNossos), uns fixos e os TM. O que sobrar fica com o ícone genérico da bolsa.
export const ICONES_ITEM_FIXOS = { 30: 'site/assets/items/dark_gem.png', 63: 'site/assets/items/goggles.png', 47: 'site/assets/items/farfetchd_stick.png', 5041: 'site/assets/items/farfetchd_stick.png', 70070: '/img/itens/golden-potion.png', 59194: '/img/itens/zmove/fragmento.png', 40530: '/img/itens/zmove/aoe-peca.png', 40575: '/img/itens/zmove/aoe-disco.png' };
export const ICONE_ITEM_GENERICO = 'site/assets/ui/menu-bolsa.png';
export function caminhoIconeRel(icon) {
  if (!icon || typeof icon !== 'string') return null;
  if (icon.startsWith('site/')) return icon;
  if (icon.startsWith('/')) return `site${icon}`;
  return `site/assets/items/${icon}`;
}
/** Mapa id -> caminho do ícone, na mesma ordem do cliente do jogo. */
export function iconesDeItens({ iconesJson = {}, itensJson = null, itensNossos = [] } = {}) {
  const ic = {};
  for (const [id, rel] of Object.entries(iconesJson ?? {})) if (typeof rel === 'string') ic[id] = rel;
  for (const i of Array.isArray(itensJson?.items) ? itensJson.items : Array.isArray(itensJson) ? itensJson : []) {
    if (i?.id != null && !ic[i.id] && i.icon) { const rel = caminhoIconeRel(i.icon); if (rel) ic[i.id] = rel; }
  }
  for (const i of Array.isArray(itensNossos) ? itensNossos : []) {
    if (i?.id != null && i.icon) ic[i.id] = i.icon.startsWith('/') ? i.icon : caminhoIconeRel(i.icon);
  }
  for (const [id, rel] of Object.entries(ICONES_ITEM_FIXOS)) ic[id] = rel;
  for (const i of [...(Array.isArray(itensJson?.items) ? itensJson.items : []), ...(Array.isArray(itensNossos) ? itensNossos : [])]) {
    const m = /^([A-Za-z]+)-Type TM Disk$/.exec(i?.name ?? '');
    if (m) ic[i.id] = `/img/itens/zmove/${m[1].toLowerCase()}.png`;
  }
  return ic;
}


/**
 * Nome de cada item: o catálogo do site (assets/items.json) e, para o que não está nele, o catálogo do
 * welcome (itensNossos: fragmentos, ovos, peças e outros itens do PokeIdle, ids 70000+) e a loja.
 * `itens` é o bloco catalogos.itens do hub ({ itensDoJogo, itensNossos, itensCompraveis }).
 */
export function nomesDeItens(itens = {}) {
  const nomes = new Map();
  const juntar = (lista) => {
    for (const i of Array.isArray(lista) ? lista : []) {
      const id = Number(i?.id ?? i?.itemId);
      const nome = i?.name ?? i?.nome;
      if (Number.isFinite(id) && id > 0 && typeof nome === 'string' && nome.trim() && !nomes.has(id)) nomes.set(id, nome.trim());
    }
  };
  juntar(itens?.itensDoJogo);
  juntar(itens?.itensNossos);
  juntar(itens?.itensCompraveis);
  return nomes;
}
