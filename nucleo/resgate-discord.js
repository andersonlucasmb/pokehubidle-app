// Diamantes do Discord do PokeIdle: o resgate do código (tag IDLE, convites) em cada conta e o que o jogo
// avisa sobre a tag. Sem Electron, para dar para testar.
//
// Como o jogo faz: no canal #reedem-codes do Discord, os botões "Resgatar Recompensa de TAG" e "Resgatar
// Recompensa de Referral" dão um código de 10 letras; ele é resgatado no jogo com /resgatar <código>, que manda
// { t: 'convite.resgatar', codigo }. O hub manda o mesmo pedido, numa conta que você escolhe, só com o seu clique.
// O hub NÃO entra no seu Discord, não clica no bot e não lê o seu privado: o código você copia de lá.

export const LINK_DISCORD = 'https://discord.gg/pokeidle';
export const CODIGO_LEN = 10;
export const MAX_REGISTROS = 60;

// O jogo usa um alfabeto sem letras e números que se confundem (shared/convites.mjs, carregado do site quando
// dá); sem ele, o hub confere só o tamanho e deixa o jogo dizer se o código vale.
export const normalizarCodigo = (bruto, mod = null) => (typeof mod?.normalizarCodigo === 'function'
  ? String(mod.normalizarCodigo(bruto))
  : String(bruto ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, CODIGO_LEN));

export const codigoValido = (codigo, mod = null) => (mod?.CODIGO_OK instanceof RegExp ? mod.CODIGO_OK.test(codigo) : /^[A-Z0-9]{10}$/.test(String(codigo ?? '')));

/** O código já usado não serve para mais nada, mas o hub guarda só o começo dele. */
export const mascararCodigo = (codigo) => (codigo ? `${String(codigo).slice(0, 3)}•••••••` : '');

// O que o jogo diz, em palavras do hub. As chaves são as do jogo (tag.*, impulso.*, convite.*).
const TEXTOS = {
  'convite.invalido': 'Código inválido. Confira as letras: o código tem 10 caracteres.',
  'convite.usado': 'Este código já foi resgatado.',
  'convite.espera': 'O jogo pediu uns segundos antes de tentar outro código.',
  'convite.falhou': 'O jogo não conseguiu resgatar agora. Tente de novo em instantes.',
  'tag.contaJaTemDiscord': 'Esta conta do jogo já tem um Discord vinculado (o vínculo não troca).',
  'tag.codigoVencido': 'O código de vínculo venceu. No #reedem-codes, clique de novo em "Resgatar Recompensa de TAG".',
  'tag.vinculadoNova': 'Discord vinculado, mas a conta do Discord tem menos de 1 ano: a tag IDLE só conta depois de 1 ano.',
  'tag.vinculadoSemTag': 'Discord vinculado. Falta pôr a tag IDLE no seu perfil do Discord.',
  'tag.vinculadoGanhouSemTag': 'Discord vinculado e diamantes na conta. Ponha a tag IDLE de volta no perfil para continuar ganhando.',
  'tag.vinculadoVolteTag': 'Discord vinculado. Ponha a tag IDLE de volta no perfil para voltar a contar.',
  'tag.vinculadoFalta': 'Discord vinculado e a tag IDLE contando. Os próximos diamantes caem sozinhos.',
  'tag.vinculadoGanhouFalta': 'Discord vinculado, diamantes na conta e a tag contando para os próximos.',
  'tag.creditada': 'Diamantes da tag IDLE na conta.',
  'tag.creditadaBoasVindas': 'Diamantes de boas-vindas da tag IDLE na conta.',
  'tag.creditadaTudo': 'Diamantes da tag IDLE na conta (boas-vindas e dias seguidos).',
  'tag.avisoIniciou': 'Tag IDLE detectada no Discord: a contagem começou.',
  'tag.avisoRemoveu': 'A tag IDLE saiu do seu perfil do Discord: a contagem zerou.',
  'tag.avisoOutra': 'A tag IDLE foi trocada pela de outro servidor: a contagem zerou.',
  'tag.avisoSaiu': 'Você saiu do servidor do Discord do PokeIdle: a contagem da tag zerou.',
  'tag.avisoReiniciou': 'A tag IDLE foi tirada e posta de novo: a contagem recomeçou.',
  'tag.avisoNova': 'A conta do Discord tem menos de 1 ano: a tag IDLE ainda não conta.',
  'impulso.creditado': 'Diamantes do impulso no servidor do Discord na conta.',
  'impulso.vinculado': 'Discord vinculado: os impulsos no servidor já contam.',
  'impulso.vinculadoGanhou': 'Discord vinculado e diamantes do impulso na conta.',
};

// Situação da tag que cada aviso deixa (para o resumo da conta).
const SITUACAO = {
  'tag.vinculadoFalta': 'contando', 'tag.vinculadoGanhouFalta': 'contando', 'tag.avisoIniciou': 'contando', 'tag.avisoReiniciou': 'contando',
  'tag.creditada': 'contando', 'tag.creditadaBoasVindas': 'contando', 'tag.creditadaTudo': 'contando',
  'tag.vinculadoSemTag': 'sem-tag', 'tag.vinculadoGanhouSemTag': 'sem-tag', 'tag.vinculadoVolteTag': 'sem-tag',
  'tag.avisoRemoveu': 'sem-tag', 'tag.avisoOutra': 'sem-tag', 'tag.avisoSaiu': 'fora-do-servidor',
  'tag.vinculadoNova': 'discord-novo', 'tag.avisoNova': 'discord-novo',
};
export const TEXTO_SITUACAO = {
  contando: 'tag IDLE contando',
  'sem-tag': 'sem a tag IDLE no perfil',
  'fora-do-servidor': 'fora do servidor do Discord',
  'discord-novo': 'Discord com menos de 1 ano',
};

export const ehAvisoDoDiscord = (chave) => /^(tag|impulso|convite)\./.test(String(chave ?? ''));

const num = (v) => Number(v).toLocaleString('pt-BR');
/** Texto do aviso, com os números que o jogo mandou (diamantes, dias). */
export function textoDoAviso(chave, p = {}) {
  const base = TEXTOS[chave] ?? null;
  if (!base) return null;
  const qtd = Number(p.qtd ?? p.ganhou);
  const extra = [];
  if (Number.isFinite(qtd) && qtd > 0 && /creditad|Ganhou/.test(chave)) extra.push(`+${num(qtd)} diamantes`);
  if (Number.isFinite(Number(p.dias)) && Number(p.dias) > 0 && /^tag\.(aviso|creditada)/.test(chave)) extra.push(`${num(p.dias)} dias`);
  if (p.tempo && /Falta/.test(chave)) extra.push(`faltam ${String(p.tempo).slice(0, 20)}`);
  return extra.length ? `${base} (${extra.join(', ')})` : base;
}

/** Diamantes que entraram, quando o aviso traz o número. */
export function diamantesDoAviso(chave, p = {}) {
  if (!/creditad|Ganhou|^convite$/.test(chave)) return 0;
  const v = Number(p.qtd ?? p.ganhou);
  return Number.isFinite(v) && v > 0 ? Math.floor(v) : 0;
}

const premioTexto = (pr) => {
  if (pr?.tipo === 'diamante') return `${num(pr.qtd)} diamantes`;
  if (pr?.tipo === 'vipPermanente') return 'VIP permanente';
  if (pr?.tipo === 'vip') return `VIP ${num(pr.dias)} dias`;
  if (pr?.tipo === 'boost') return `${num(pr.horas)} h de boost ${String(pr.boost ?? '').slice(0, 12)}`;
  if (pr?.tipo === 'bola') return `${num(pr.qtd)} Beast Balls`;
  return null;
};

/**
 * Registro do Discord por conta: resgates feitos pelo hub e avisos do jogo sobre a tag.
 * Cada linha: { em, nick, tipo: 'resgate' | 'aviso', codigo (mascarado), estado, texto, diamantes }.
 */
export class RegistroDiscord {
  constructor(salvo = {}, { agora = () => Date.now() } = {}) {
    this.agora = agora;
    this.lista = Array.isArray(salvo?.lista) ? salvo.lista.filter((x) => x && typeof x === 'object').slice(0, MAX_REGISTROS) : [];
    this.situacao = salvo?.situacao && typeof salvo.situacao === 'object' ? { ...salvo.situacao } : {};
  }

  anotarResgate(nick, codigo) {
    const r = { em: this.agora(), nick, tipo: 'resgate', codigo: mascararCodigo(codigo), estado: 'enviado', texto: 'Código enviado ao jogo, esperando a resposta.', diamantes: 0 };
    this.lista.unshift(r);
    this.lista.length = Math.min(this.lista.length, MAX_REGISTROS);
    return r;
  }

  pendente(nick) {
    return this.lista.find((x) => x.nick === nick && x.tipo === 'resgate' && x.estado === 'enviado' && this.agora() - x.em < 60_000) ?? null;
  }

  /** Resposta { t: 'convite' } do jogo: recusa (chave) ou marco com prêmios. */
  aoConvite(nick, m = {}) {
    const r = this.pendente(nick) ?? this.anotarAviso(nick, null, {});
    if (m.recusa) {
      Object.assign(r, { estado: 'recusado', texto: textoDoAviso(m.recusa) ?? `O jogo recusou (${String(m.recusa).slice(0, 60)}).` });
      return r;
    }
    const premios = (Array.isArray(m.premios) ? m.premios : []).map(premioTexto).filter(Boolean);
    const diamantes = (Array.isArray(m.premios) ? m.premios : []).filter((p) => p?.tipo === 'diamante').reduce((s, p) => s + (Number(p.qtd) || 0), 0);
    Object.assign(r, {
      estado: 'resgatado',
      texto: m.marco != null ? `Resgatado: marco de ${num(m.marco)} convidados${premios.length ? ` (${premios.join(', ')})` : ''}.` : 'Código resgatado.',
      diamantes,
    });
    return r;
  }

  anotarAviso(nick, chave, p = {}) {
    // Aviso de vínculo logo depois de um resgate: é a resposta dele.
    const pend = chave ? this.pendente(nick) : null;
    const texto = chave ? textoDoAviso(chave, p) : 'Resposta do jogo.';
    const diamantes = chave ? diamantesDoAviso(chave, p) : 0;
    if (SITUACAO[chave]) this.situacao[nick] = { situacao: SITUACAO[chave], em: this.agora() };
    if (pend && /vinculad|contaJaTem|codigoVencido/.test(String(chave))) {
      Object.assign(pend, { estado: /contaJaTem|codigoVencido/.test(chave) ? 'recusado' : 'resgatado', texto, diamantes });
      return pend;
    }
    const r = { em: this.agora(), nick, tipo: 'aviso', codigo: '', estado: 'aviso', texto, diamantes };
    this.lista.unshift(r);
    this.lista.length = Math.min(this.lista.length, MAX_REGISTROS);
    return r;
  }

  vencer() {
    for (const r of this.lista) {
      if (r.tipo === 'resgate' && r.estado === 'enviado' && this.agora() - r.em >= 60_000) Object.assign(r, { estado: 'sem-resposta', texto: 'O jogo não respondeu. Confira os diamantes no jogo antes de tentar de novo.' });
    }
  }

  daConta(nick, n = 12) {
    return this.lista.filter((x) => x.nick === nick).slice(0, n);
  }

  diamantesDaConta(nick, desde = 0) {
    return this.lista.filter((x) => x.nick === nick && x.em >= desde).reduce((s, x) => s + (Number(x.diamantes) || 0), 0);
  }

  paraSalvar() {
    return { lista: this.lista.slice(0, MAX_REGISTROS), situacao: this.situacao };
  }
}
