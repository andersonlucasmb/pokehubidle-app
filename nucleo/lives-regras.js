// Quem vai em cada lugar das lives. Sem Electron, para dar para testar.
//  1. live fixa que está no ar fica;
//  2. live fixa que saiu do ar cede o lugar para outra (volta sozinha quando entrar no ar de novo);
//  3. no automático, a live atual fica enquanto estiver no ar (não troca à toa), a não ser que uma live
//     de canal onde você é sub esteja no ar e livre: aí ela entra no lugar de uma que não é sub;
//  4. o que sobrar pega a primeira live livre da lista, com os canais onde você é sub na frente.
// Sem lista do jogo para a plataforma (conta desconectada), ninguém troca.
// `soManual`: plataformas em que o hub não escolhe sozinho (só abre a live escolhida). Hoje nenhuma.
// `subs`: { twitch: ['canal', ...], kick: [...] } — canais marcados como "sou sub".
// `lugares`: [{ plataforma, escolha: { canal }, canal }]. Devolve [{ destino, substituto }] na mesma ordem.
export const SO_MANUAL = new Set();

export function distribuirLives(lugares, aoVivo, { soManual = SO_MANUAL, subs = {} } = {}) {
  const ehSub = (p, c) => (subs[p] ?? []).includes(c);
  const lista = (p) => {
    const l = aoVivo[p] ?? [];
    return [...l.filter((o) => ehSub(p, o.canal)), ...l.filter((o) => !ehSub(p, o.canal))];
  };
  const temLista = (p) => (aoVivo[p] ?? []).length > 0;
  const noAr = (p, c) => !temLista(p) || (aoVivo[p] ?? []).some((o) => o.canal === c);
  const chave = (p, c) => `${p}:${c}`;
  const usados = new Set();
  const destino = new Map();
  const usar = (i, p, c) => { destino.set(i, c); if (c) usados.add(chave(p, c)); };
  lugares.forEach((l, i) => {
    const e = l.escolha.canal;
    const manual = soManual.has(l.plataforma);
    if (e === 'off' || (manual && e === 'auto')) destino.set(i, null);
    else if (manual) {
      const livre = noAr(l.plataforma, e) && !usados.has(chave(l.plataforma, e));
      usar(i, l.plataforma, livre ? e : null);
    } else if (e !== 'auto' && noAr(l.plataforma, e) && !usados.has(chave(l.plataforma, e))) usar(i, l.plataforma, e);
  });
  // canais com sub no ar que ainda não estão em nenhum lugar
  const subLivre = (p) => lista(p).find((o) => ehSub(p, o.canal) && !usados.has(chave(p, o.canal))
    && !lugares.some((l, j) => !destino.has(j) && l.plataforma === p && l.canal === o.canal));
  lugares.forEach((l, i) => {
    if (destino.has(i) || !l.canal) return;
    if (!noAr(l.plataforma, l.canal) || usados.has(chave(l.plataforma, l.canal))) return;
    if (!ehSub(l.plataforma, l.canal) && temLista(l.plataforma)) {
      const s = subLivre(l.plataforma);
      if (s) { usar(i, l.plataforma, s.canal); return; }
    }
    usar(i, l.plataforma, l.canal);
  });
  lugares.forEach((l, i) => {
    if (destino.has(i)) return;
    const livre = lista(l.plataforma).find((o) => !usados.has(chave(l.plataforma, o.canal)));
    usar(i, l.plataforma, livre?.canal ?? null);
  });
  return lugares.map((l, i) => {
    const d = destino.get(i);
    const fixa = !['auto', 'off'].includes(l.escolha.canal);
    return { destino: d, substituto: fixa && d !== l.escolha.canal && d != null };
  });
}
