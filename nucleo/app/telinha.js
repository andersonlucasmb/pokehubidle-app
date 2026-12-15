// Telinha da conta (como no hub do PC): o que a conta está enfrentando agora e as últimas lutas,
// a partir dos eventos de batalha que o jogo já manda. Só leitura: nada aqui manda comando.

export const MAX_FEED = 12;
const ITENS_RAROS = new Set([70000, 70011, 70012, 70013]);

/** Só o que a telinha precisa de cada evento de batalha do jogo (o mesmo resumo do hub). */
export function resumirEvento(e) {
  switch (e?.k) {
    case 'spawn': return { tipo: 'spawn', nome: e.nome ?? null };
    case 'morte': return e.quem === 'selvagem'
      ? { tipo: 'abate', nome: e.nome ?? null, xp: e.xpTreinador ?? e.xp ?? 0, ouro: e.ouro ?? 0, raro: (e.drops ?? []).some((d) => ITENS_RAROS.has(Number(d.itemId))) }
      : { tipo: 'desmaio' };
    case 'bola': return { tipo: 'bola', shiny: !!e.shiny, sucesso: !!e.sucesso };
    case 'capturado': return { tipo: 'captura', nome: e.pokemon?.nome ?? null, nivel: e.pokemon?.level ?? null, qualidade: e.pokemon?.quality ?? null, shiny: !!e.pokemon?.shiny };
    case 'fugiu': return { tipo: 'fugiu', nome: e.nome ?? null };
    case 'levelup': return { tipo: 'nivel', nivel: e.nivel ?? e.level ?? null };
    case 'evolucao': return { tipo: 'evolucao', nome: e.nome ?? null };
    default: return null;
  }
}

/** Uma linha da telinha: { classe, icone, texto, mais, pk } ou null (evento que não aparece). */
export function linhaDoEvento(e) {
  const nome = (n, padrao) => (n ? String(n) : padrao);
  switch (e?.tipo) {
    case 'abate': return { classe: 'abate', icone: '▲', texto: `${nome(e.nome, 'Selvagem')} derrotado`, mais: { xp: Number(e.xp) || 0, ouro: Number(e.ouro) || 0, raro: !!e.raro }, pk: e.nome ?? null };
    case 'captura': return e.shiny
      ? { classe: 'shiny', icone: '✦', texto: `${nome(e.nome, 'Pokémon')} shiny capturado!`, mais: { nivel: e.nivel ?? null }, pk: e.nome ?? null }
      : { classe: 'captura', icone: '◎', texto: `${nome(e.nome, 'Pokémon')} capturado`, mais: { nivel: e.nivel ?? null, qualidade: e.qualidade ?? null }, pk: e.nome ?? null };
    case 'bola': return e.shiny ? { classe: 'shiny', icone: '✦', texto: 'Shiny à vista!', mais: { fechou: !!e.sucesso }, pk: null } : null;
    case 'desmaio': return { classe: 'desmaio', icone: '✖', texto: 'Seu pokémon desmaiou', mais: null, pk: null };
    case 'fugiu': return { classe: 'fugiu', icone: '·', texto: `${nome(e.nome, 'Selvagem')} escapou da bola`, mais: null, pk: e.nome ?? null };
    case 'nivel': return { classe: 'captura', icone: '★', texto: e.nivel ? `Subiu para o nível ${e.nivel}` : 'Subiu de nível', mais: null, pk: null };
    case 'evolucao': return { classe: 'captura', icone: '★', texto: `${nome(e.nome, 'Pokémon')} evoluiu`, mais: null, pk: e.nome ?? null };
    default: return null;
  }
}

/** Telinhas de todas as contas. `anotar` devolve { mudou, brilhou } para a tela saber se acende o visor. */
export class Telinhas {
  constructor() { this.porConta = new Map(); }

  de(nick) { return this.porConta.get(nick) ?? { alvo: null, feed: [], brilhoEm: 0 }; }

  anotar(nick, evento, em) {
    const r = resumirEvento(evento);
    if (!r) return { mudou: false, brilhou: false };
    const t = this.de(nick);
    if (r.tipo === 'spawn') {
      this.porConta.set(nick, { ...t, alvo: r.nome ?? t.alvo });
      return { mudou: true, brilhou: false };
    }
    const linha = linhaDoEvento(r);
    if (!linha) return { mudou: false, brilhou: false };
    const feed = [{ ...linha, em }, ...t.feed].slice(0, MAX_FEED);
    const brilhou = linha.classe === 'shiny';
    this.porConta.set(nick, { alvo: r.tipo === 'abate' && r.nome ? r.nome : t.alvo, feed, brilhoEm: brilhou ? em : t.brilhoEm });
    return { mudou: true, brilhou };
  }

  esquecer(nick) { this.porConta.delete(nick); }
}
