// Drops raros que viram aviso. A lista é a do próprio jogo: os fragmentos e o osso que caem nas hunts e os drops
// raros de boss que o jogo marca com som próprio (peças de TM, fragmentos de Mega, Mystic Ticket e Safari Ticket).
// Os ids das peças de TM e dos fragmentos de Mega vêm do welcome do jogo (tmResearcher e mega) quando ele manda;
// os de reserva são os do cliente 1.563. Você escolhe quais avisam. Sem Electron, para dar para testar.

export const DROPS_RAROS_PADRAO = Object.freeze([
  { id: 70011, nome: 'Fragmento de chave', grupo: 'hunt' },
  { id: 70012, nome: 'Fragmento de shiny', grupo: 'hunt' },
  { id: 70013, nome: 'Fragmento de bicicleta', grupo: 'hunt' },
  { id: 70017, nome: 'Fragmento de Ovo Shiny', grupo: 'hunt' },
  { id: 70018, nome: 'Osso do Sacrifício', grupo: 'hunt' },
  { id: 59194, nome: 'Peça de TM (Z-Move)', grupo: 'boss', chave: 'pieceElemental' },
  { id: 40530, nome: 'Peça de TM AoE', grupo: 'boss', chave: 'pieceAoe' },
  { id: 70014, nome: 'Fragmento de Mega Stone', grupo: 'boss', chave: 'fragmentoId' },
  { id: 70015, nome: 'Fragmento de Mega Shiny Stone', grupo: 'boss', chave: 'fragmentoShinyId' },
  { id: 70090, nome: 'Mystic Ticket', grupo: 'boss' },
  { id: 70095, nome: 'Safari Ticket', grupo: 'boss' },
].map(Object.freeze));

export const GRUPOS_DROP = Object.freeze({ hunt: 'Nas hunts', boss: 'Boss e Torre' });

// Mapa id -> nome (a galeria e os avisos antigos usam assim).
export const DROPS_RAROS = Object.freeze(Object.fromEntries(DROPS_RAROS_PADRAO.map((d) => [d.id, d.nome])));

/** O catálogo com os ids que o jogo mandou no welcome (tmResearcher.pieceElemental/pieceAoe, mega.fragmentoId/fragmentoShinyId). */
export function catalogoDeDropsRaros(welcome = null) {
  const tm = welcome?.tmResearcher ?? {};
  const mega = welcome?.mega ?? {};
  const doJogo = { pieceElemental: tm.pieceElemental, pieceAoe: tm.pieceAoe, fragmentoId: mega.fragmentoId, fragmentoShinyId: mega.fragmentoShinyId };
  return DROPS_RAROS_PADRAO.map((d) => {
    const id = d.chave && Number.isSafeInteger(Number(doJogo[d.chave])) && Number(doJogo[d.chave]) > 0 ? Number(doJogo[d.chave]) : d.id;
    return { id, nome: d.nome, grupo: d.grupo };
  });
}

/** Preferência { [id]: false } -> conjunto de ids que avisam (todos ligados por padrão). */
export function idsQueAvisam(catalogo = DROPS_RAROS_PADRAO, desligados = {}) {
  return new Set(catalogo.filter((d) => desligados?.[d.id] !== false && desligados?.[String(d.id)] !== false).map((d) => d.id));
}

/** Guarda só os desligados (o padrão é avisar). */
export function normalizarDropsDesligados(x = {}) {
  const out = {};
  for (const [k, v] of Object.entries(x ?? {})) if (v === false && /^\d{1,9}$/.test(k)) out[k] = false;
  return out;
}

/** Drops raros de um evento de batalha (abate de selvagem ou boss derrotado), só os que avisam. */
export function dropsRarosDoEvento(e, ids) {
  if (!e || !((e.k === 'morte' && e.quem === 'selvagem') || e.k === 'bossMorto')) return [];
  return (Array.isArray(e.drops) ? e.drops : []).filter((d) => ids.has(Number(d?.itemId)) && Number(d?.qtd ?? 1) > 0);
}
