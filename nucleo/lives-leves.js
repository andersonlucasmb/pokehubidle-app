// Lives mais leves (1.1.1, em teste). Sem Electron, para dar para testar.
//
// 1. Lives sem imagem: o player de cada live continua tocando (é ele que conta como "assistindo" para a Twitch e
//    a Kick), só que escondido. A página do player continua achando que está visível (o hub desliga a
//    economia de segundo plano do Chromium nessas páginas), então o vídeo não para; o que some é o trabalho de
//    desenhar quatro vídeos na janela. A imagem volta no lugar em que você apertar "Ver vídeo".
// 2. Qualidade na Kick: a Kick não tem um ajuste salvo como a Twitch (video-quality). O player dela (Amazon IVS)
//    fica preso à React da página; o hub acha o player pelo <video>, como fazem scripts públicos de qualidade
//    da Kick, e escolhe a qualidade pedida no seletor da telinha (160p por padrão). "Máxima" volta ao
//    automático da própria Kick. Só lê e escolhe a qualidade: não pausa, não muda o volume, não clica em nada.

export const MOSTRAR_VIDEO_PADRAO = false;

// Altura (linhas) de cada opção do seletor de qualidade. 'maxima' = automático da plataforma.
export const ALTURA_DA_ESCOLHA = Object.freeze({ '160p': 160, '360p': 360, '480p': 480, '720p': 720 });

/**
 * Qual qualidade da lista da Kick usar para a escolha do seletor.
 *  nomes: os nomes das qualidades que o player oferece (ex.: ['1080p60', '720p60', '480p30', '360p30', '160p30'])
 *  escolha: '160p' | '360p' | '480p' | '720p' | 'maxima'
 * Devolve o nome escolhido, ou null para deixar no automático (escolha 'maxima', lista vazia ou desconhecida).
 * Sem a altura pedida na lista: a maior que não passe dela; se todas passam, a menor de todas.
 */
export function escolherQualidadeKick(nomes, escolha) {
  const alvo = ALTURA_DA_ESCOLHA[escolha];
  if (!alvo || !Array.isArray(nomes)) return null;
  const lista = nomes
    .map((nome) => ({ nome: String(nome), altura: Number(/^(\d{3,4})p/i.exec(String(nome))?.[1]) }))
    .filter((q) => q.altura > 0);
  if (!lista.length) return null;
  const exata = lista.filter((q) => q.altura === alvo);
  if (exata.length) return exata.sort((a, b) => taxa(a.nome) - taxa(b.nome))[0].nome; // 160p30 antes de 160p60
  const abaixo = lista.filter((q) => q.altura < alvo).sort((a, b) => b.altura - a.altura || taxa(a.nome) - taxa(b.nome));
  if (abaixo.length) return abaixo[0].nome;
  return lista.sort((a, b) => a.altura - b.altura || taxa(a.nome) - taxa(b.nome))[0].nome;
}
const taxa = (nome) => Number(/p(\d+)/i.exec(nome)?.[1] ?? 0);

/**
 * Script que roda na página do player da Kick: acha o player IVS pela árvore da React a partir do <video> e
 * aplica a escolha. Devolve { ok, motivo?, nomes, aplicada, auto }.
 */
export function scriptQualidadeKick(escolha) {
  return `(() => {
    const escolher = ${escolherQualidadeKick.toString()};
    const ALTURA_DA_ESCOLHA = ${JSON.stringify(ALTURA_DA_ESCOLHA)};
    const taxa = ${taxa.toString()};
    const video = document.querySelector('video');
    if (!video) return { ok: false, motivo: 'sem vídeo na página' };
    const chave = Object.keys(video).find((k) => k.startsWith('__reactFiber'));
    if (!chave) return { ok: false, motivo: 'player ainda montando' };
    const ehPlayer = (v) => !!v && typeof v === 'object' && typeof v.getQualities === 'function'
      && typeof v.setQuality === 'function' && typeof v.setAutoQualityMode === 'function';
    const vistos = new Set();
    const nosGanchos = (no) => {
      for (let s = no?.memoizedState, n = 0; s && n < 200; s = s.next, n++) {
        const v = s.memoizedState;
        if (ehPlayer(v)) return v;
        if (v && typeof v === 'object') {
          if (ehPlayer(v.current)) return v.current;
          try { for (const x of Object.values(v)) { if (ehPlayer(x)) return x; if (x && typeof x === 'object' && ehPlayer(x.current)) return x.current; } } catch { /* objeto fechado */ }
        }
      }
      return null;
    };
    const andar = (no, prof) => {
      if (!no || prof > 50 || vistos.has(no)) return null;
      vistos.add(no);
      if (ehPlayer(no.stateNode)) return no.stateNode;
      return nosGanchos(no) || andar(no.return, prof + 1) || andar(no.child, prof + 1) || andar(no.sibling, prof + 1);
    };
    let p = null;
    try { p = andar(video[chave], 0); } catch { p = null; }
    if (!p) return { ok: false, motivo: 'player da Kick não encontrado' };
    const qs = p.getQualities() || [];
    const nomes = qs.map((q) => q && q.name).filter(Boolean);
    if (!nomes.length) return { ok: false, motivo: 'a Kick ainda não listou as qualidades' };
    const nome = escolher(nomes, ${JSON.stringify(escolha)});
    if (!nome) { p.setAutoQualityMode(true); return { ok: true, nomes, aplicada: null, auto: true }; }
    const atual = (typeof p.getQuality === 'function' && p.getQuality()) || null;
    const auto = typeof p.isAutoQualityMode === 'function' ? p.isAutoQualityMode() : null;
    if (atual && atual.name === nome && auto === false) return { ok: true, nomes, aplicada: nome, auto: false, jaEstava: true };
    p.setAutoQualityMode(false);
    p.setQuality(qs.find((q) => q && q.name === nome));
    return { ok: true, nomes, aplicada: nome, auto: false };
  })()`;
}
