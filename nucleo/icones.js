// Nome da espécie -> looktype do ícone na folha do jogo (o feed de batalha só traz o nome).
// O catálogo bruto ainda traz o looktype antigo de muitas espécies (Charizard 67); o jogo desenha as
// normais com 60000 + número da espécie (LOOKTYPE_NORMAL_BASE do cliente). Fica o que tem ícone na folha:
// em 25/11 isso cobria 1.095 de 1.227 espécies (as formas especiais ficam sem ícone).
export const LOOKTYPE_NORMAL_BASE = 60000;

// Prefixos das variantes da Outland (shared/outland-sprite-dex.mjs do cliente): "Brave Nidoking" usa o desenho
// do Nidoking. O catálogo traz um looktype próprio que não existe nas folhas; o jogo herda o da espécie base.
export const PREFIXOS_OUTLAND = ['Brave ', 'Tribal ', 'Ancient ', 'War ', 'Furious ', 'Charged ', 'Magnetic ', 'Evil ', 'Freezing ', 'Psy ', 'Heavy ', 'Milch-', 'Roll ', 'Hard ', 'Brute ', 'Enraged ', 'Dark ', 'Trickmaster ', 'Banshee ', 'Taekwondo ', 'Enigmatic ', 'Magma ', 'Toxic '];
export function nomeBaseOutland(nome = '') {
  const n = String(nome ?? '').trim();
  const p = PREFIXOS_OUTLAND.find((x) => n.toLowerCase().startsWith(x.toLowerCase()));
  return p ? n.slice(p.length).trim() : null;
}

export function nomesParaIcones(especies, slots = {}) {
  const temIcone = (lt) => !!slots[String(lt)];
  const nomes = {};
  for (const e of especies?.values?.() ?? []) {
    const nome = String(e?.name ?? e?.nome ?? '').toLowerCase();
    if (!nome || (nomes[nome] && temIcone(nomes[nome]))) continue;
    const candidatos = [Number(e?.looktype), LOOKTYPE_NORMAL_BASE + Number(e?.pokeId)].filter((x) => Number.isFinite(x) && x > 1);
    const lt = candidatos.find(temIcone) ?? candidatos[0];
    if (lt) nomes[nome] = lt;
  }
  // Variantes da Outland sem ícone próprio: o da espécie base (como o jogo faz).
  for (const e of especies?.values?.() ?? []) {
    const nome = String(e?.name ?? e?.nome ?? '').toLowerCase();
    const base = nomeBaseOutland(nome)?.toLowerCase();
    if (!nome || !base || temIcone(nomes[nome])) continue;
    if (nomes[base] && temIcone(nomes[base])) nomes[nome] = nomes[base];
  }
  return nomes;
}

/**
 * Retrato de um looktype que não está na folha de ícones (Megas, formas, skins): o primeiro quadro virado para
 * a frente (direção 3) da folha de animação em assets/asset-packs, como o cliente faz (sprites.mjs).
 * Devolve { imagem, x, y, w, h } (imagem = caminho em /assets/asset-packs/...) ou null.
 */
export function quadroDoRetrato(manifest) {
  const cat = Object.values(manifest?.categories ?? {})[0];
  const paginas = Array.isArray(cat?.pages) ? cat.pages : [];
  let melhor = null;
  for (const [chave, asset] of Object.entries(manifest?.assets ?? {})) {
    const stem = String(chave).split('/').pop().replace(/\.png$/, '');
    if (stem.endsWith('_template')) continue;
    const n = stem.split('_').map(Number);
    const f = asset?.frames?.[0];
    if (!f || !Number.isFinite(n[0])) continue;
    const nota = (n[3] === 3 ? 0 : 10) + (n[0] - 1); // de frente e o primeiro quadro primeiro
    if (!melhor || nota < melhor.nota) melhor = { nota, f };
  }
  if (!melhor) return null;
  const pag = paginas[melhor.f.page ?? 0];
  const imagem = typeof pag?.image === 'string' ? pag.image.replace(/^\/assets-packs/, '/assets/asset-packs') : null;
  if (!imagem || !/^\/assets\/asset-packs\/[A-Za-z0-9_\-./]+\.(png|webp)$/.test(imagem) || imagem.includes('..')) return null;
  const { x, y, w, h } = melhor.f;
  if (![x, y, w, h].every((v) => Number.isFinite(v) && v >= 0) || !w || !h) return null;
  return { imagem, x, y, w, h };
}
