// Os dados públicos do jogo que o motor de hunt precisa, baixados do próprio pokeidle.io:
// os módulos `shared/` (fórmulas de XP, ouro, recarga, tipos e stats) e o catálogo de espécies.
// Ficam guardados no armazém da plataforma (pasta no PC, armazenamento do app no Android) e são
// renovados a cada 6 horas. Nada disso precisa de login, e nada do jogo vai para o repositório.
//
// Para rodar os módulos sem gravar arquivos, cada um vira uma URL própria (data: no Node, blob:
// na WebView), montada de baixo para cima: as dependências primeiro, depois quem importa.

const RAIZ = 'https://pokeidle.io/';
const VALIDADE_MS = 6 * 3_600_000;

export const MODULOS = {
  cooldown: 'shared/cooldown-golpes.mjs',
  recompensa: 'shared/recompensa-hunt.mjs',
  tipos: 'shared/tipo-efetividade.mjs',
  nota: 'shared/nota-pokemon.mjs',
  mistico: 'shared/mistico.mjs',
  // os passos que o cliente do jogo usa para montar o catálogo de espécies
  especiais: 'shared/golpes-especiais.mjs',
  planilhas: 'shared/golpes-planilhas.mjs',
  outland: 'shared/outland.mjs',
  baseOutland: 'shared/herdar-base-outland.mjs',
  golpesOrre: 'shared/herdar-golpes-orre.mjs',
  megas: 'shared/megas.mjs',
  evolucoes: 'shared/evolucoes-cruzadas.mjs',
  ajustes: 'shared/ajustes-especie-espelho.mjs',
  // teto de captura (degrau evolutivo de cada espécie), fórmula de captura e bônus de XP
  ramificadas: 'shared/evolucoes-ramificadas.mjs',
  tetoCaptura: 'shared/teto-captura.mjs',
  capturaDegrau: 'shared/captura-degrau.mjs',
  analyser: 'hunt-analyser.mjs',
  sazonal: 'shared/dia-sazonal.mjs',
  chocadeira: 'shared/chocadeira.mjs',
  // taxa de venda do mercado e o nível que conta no PvP (ranqueado, ginásio e guerra)
  taxa: 'shared/taxa-mercado.mjs',
  ginasios: 'shared/ginasios.mjs',
  // formas finais de cada espécie (a nota "potencial" da Calculadora e do mercado)
  potencial: 'shared/potencial-nota.mjs',
  // quem o jogo chama de "especial" na venda ao NPC (shiny, lendário, Mega, P5…)
  vendaEspeciais: 'shared/venda-especiais.mjs',
  // Torre Eterna (o slug dos andares, a virada do dia) e a versão dos Termos de Uso
  torre: 'shared/torre.mjs',
  // Prey: quais cartelas valem hoje (efeitosDoPrey)
  prey: 'shared/prey.mjs',
  // Passe de Batalha: a trilha de 30 dias e as contas do dia (estadoDoPasse)
  passe: 'shared/passe-batalha.mjs',
  termos: 'shared/termos.mjs',
  // Habilidades do Inicial (abates até o Ao2 e o TM) e a fatia do Exp. Share segurado (XP Share da Equipe)
  inicial: 'shared/habilidades-inicial.mjs',
  xpShareHeld: 'shared/xp-share-held.mjs',
  // Códigos do Discord (o formato do código do /resgatar)
  convites: 'shared/convites.mjs',
  // Itens que ficam presos na conta quando comprados no Mercado (não dá para anunciar de novo)
  itemPreso: 'shared/item-preso.mjs',
};

const CATALOGOS = {
  cr: { caminho: 'assets/creatures.json', opcional: false },
  novos: { caminho: 'assets/creatures-novos.json', opcional: true },
  outlandNovos: { caminho: 'assets/creatures-outland-novos.json', opcional: true },
  formas: { caminho: 'assets/creatures-formas.json', opcional: true },
  overrides: { caminho: 'assets/creatures-audit-overrides.json', opcional: true },
  itens: { caminho: 'assets/items.json', opcional: true }, // nomes, categoria (heal, revive) e cura dos itens
};

const OPCIONAIS = new Set(['ajustes', 'ramificadas', 'tetoCaptura', 'capturaDegrau', 'analyser', 'sazonal', 'chocadeira', 'taxa', 'ginasios', 'potencial', 'vendaEspeciais', 'torre', 'termos', 'prey', 'passe', 'inicial', 'xpShareHeld', 'convites', 'itemPreso']);


const ESPECIFICADORES = [
  /(\bfrom\s*)(['"])([^'"]+)\2/g,
  /(\bimport\s*)(['"])([^'"]+)\2/g,
  /(\bimport\s*\(\s*)(['"])([^'"]+)\2/g,
];

// Guarda e lê o texto no armazém; devolve o texto ou null. `validadeMs` decide se a cópia ainda serve.
async function doArmazem(armazem, chave, validadeMs, agora) {
  try {
    const c = await armazem.ler(chave);
    if (c && typeof c.texto === 'string' && agora - (Number(c.em) || 0) < validadeMs) return c.texto;
  } catch { /* armazém ilegível: baixa de novo */ }
  return null;
}

// Marca guardada quando o site responde 404: sem rede, o app sabe que o arquivo não existe.
const AUSENTE = '\u0000ausente';

async function textoDoSite(caminhoNoSite, { armazem, buscar, forcar, agora, opcional = false }) {
  const chave = `jogo/${caminhoNoSite}`;
  const naoExiste = () => {
    if (opcional) return null;
    throw Object.assign(new Error(`${caminhoNoSite}: HTTP 404`), { status: 404 });
  };
  if (!forcar) {
    const guardado = await doArmazem(armazem, chave, VALIDADE_MS, agora);
    if (guardado === AUSENTE) return naoExiste();
    if (guardado !== null) return guardado;
  }
  let r = null;
  try { r = await buscar(new URL(caminhoNoSite, RAIZ).href); } catch { /* sem rede */ }
  if (r?.ok) {
    const texto = await r.text();
    await armazem.gravar(chave, texto);
    return texto;
  }
  if (r?.status === 404) {
    await armazem.gravar(chave, AUSENTE);
    return naoExiste();
  }
  // Sem rede (comum no celular): a cópia velha serve melhor que nada.
  const velho = await doArmazem(armazem, chave, Infinity, agora);
  if (velho === AUSENTE) return naoExiste();
  if (velho !== null) return velho;
  if (opcional) return null;
  throw Object.assign(new Error(`${caminhoNoSite}: ${r ? `HTTP ${r.status}` : 'sem rede'}`), { status: r?.status ?? 0 });
}

// URL de um módulo a partir do texto: data: onde há Buffer (Node), blob: na WebView.
export function urlDeModulo(texto) {
  if (globalThis.Buffer) return `data:text/javascript;base64,${globalThis.Buffer.from(texto, 'utf8').toString('base64')}`;
  if (globalThis.Blob && globalThis.URL?.createObjectURL) return URL.createObjectURL(new Blob([texto], { type: 'text/javascript' }));
  return `data:text/javascript;charset=utf-8,${encodeURIComponent(texto)}`;
}

/**
 * Baixa um módulo e tudo que ele importa (só do próprio pokeidle.io) e devolve a URL que o
 * importa já com as dependências trocadas pelas URLs delas.
 */
async function urlDoModulo(caminhoNoSite, ctx, pilha = []) {
  if (ctx.prontos.has(caminhoNoSite)) return ctx.prontos.get(caminhoNoSite);
  if (pilha.includes(caminhoNoSite)) throw new Error(`importação circular em ${[...pilha, caminhoNoSite].join(' > ')}`);
  const texto = await textoDoSite(caminhoNoSite, ctx);
  const daqui = new URL(caminhoNoSite, RAIZ);
  const deps = [];
  for (const re of ESPECIFICADORES) {
    for (const m of texto.matchAll(re)) {
      const spec = m[3];
      if (!spec.startsWith('.') && !spec.startsWith('/')) continue;
      const alvo = new URL(spec, daqui);
      if (alvo.origin !== daqui.origin) continue;
      deps.push([spec, alvo.pathname.replace(/^\//, '')]);
    }
  }
  const urls = new Map();
  for (const [spec, noSite] of deps) urls.set(spec, await urlDoModulo(noSite, ctx, [...pilha, caminhoNoSite]));
  let reescrito = texto;
  for (const re of ESPECIFICADORES) {
    reescrito = reescrito.replace(re, (tudo, antes, aspas, spec) => (urls.has(spec) ? `${antes}${aspas}${urls.get(spec)}${aspas}` : tudo));
  }
  const url = ctx.fazerUrl(reescrito);
  ctx.prontos.set(caminhoNoSite, url);
  return url;
}

/** O catálogo de espécies na ordem em que o cliente do jogo monta (golpes, bases, megas). */
export function montarCatalogo(mod, fontes) {
  const lista = [];
  for (const k of ['cr', 'novos', 'outlandNovos', 'formas']) lista.push(...(fontes[k]?.creatures ?? []));
  mod.outland?.aplicarRemapOutlandLista?.(lista);
  for (const o of fontes.overrides?.overrides ?? []) {
    const c = lista.find((x) => x.pokeId === o.pokeId);
    if (!c) continue;
    for (const k of ['baseHp', 'baseAtk', 'baseDef', 'baseSpAtk', 'baseSpDef', 'baseSpeed']) if (typeof o[k] === 'number') c[k] = o[k];
    if (Array.isArray(o.attacks)) c.attacks = o.attacks.map((a) => ({ ...a }));
  }
  const porId = (id) => lista.filter((c) => c.pokeId === id);
  mod.ajustes?.aplicarAjustesTipos?.(porId);
  mod.planilhas?.aplicarGolpesDasPlanilhas?.(porId);
  mod.baseOutland?.herdarBaseOutland?.(lista);
  mod.evolucoes?.aplicarCadeiasTruncadas?.(lista);
  mod.evolucoes?.normalizarEvolveLevel600?.(lista);
  mod.ajustes?.aplicarAjustesHuntLevel?.((id) => lista.find((c) => c.pokeId === id));
  const especies = new Map();
  for (const c of lista) {
    if (mod.outland?.isEspelhoFantasmaPokeId?.(c.pokeId)) continue;
    mod.especiais?.injetarGolpesEspeciais?.(c);
    especies.set(c.pokeId, c);
  }
  mod.golpesOrre?.herdarGolpesOrre?.(lista);
  // Depois dos golpes, como no cliente: níveis de evolução e, por último, o teto de captura de cada espécie.
  mod.evolucoes?.aplicarEvolucoesEntreGeracoes?.(lista);
  mod.ramificadas?.alinharNivelPadraoRamificado?.(lista);
  mod.evolucoes?.corrigirNiveisDeEvolucao?.(lista);
  mod.tetoCaptura?.aplicarTetoDeCaptura?.(lista, (id) => especies.get(id));
  for (const mega of mod.megas?.criarEspeciesMega?.(lista) ?? []) especies.set(mega.pokeId, mega);
  return especies;
}

/**
 * Carrega os módulos e o catálogo. `armazem` guarda as cópias ({ ler(chave), gravar(chave, texto) });
 * `buscar` é o fetch da plataforma. Devolve { mod, especies, itens, carregadoEm }.
 */
export async function carregarJogo({ armazem, buscar = fetch, forcar = false, fazerUrl = urlDeModulo, importar = (u) => import(u), agora = Date.now() }) {
  const ctx = { armazem, buscar, forcar, fazerUrl, agora, prontos: new Map() };
  const mod = {};
  for (const [chave, caminho] of Object.entries(MODULOS)) {
    try {
      mod[chave] = await importar(await urlDoModulo(caminho, ctx));
    } catch (erro) {
      if (OPCIONAIS.has(chave) || erro.status === 404) continue;
      throw erro;
    }
  }
  const fontes = {};
  for (const [k, c] of Object.entries(CATALOGOS)) {
    const texto = await textoDoSite(c.caminho, { ...ctx, opcional: c.opcional });
    fontes[k] = texto === null ? null : JSON.parse(texto);
  }
  return { mod, especies: montarCatalogo(mod, fontes), itens: fontes.itens?.items ?? [], carregadoEm: Date.now() };
}

// Tempo por abate de cada mapa, tirado do simulador do próprio jogo e publicado pelo pokeidleguide.io
// (data/jogo/ritmo-do-jogo.json). É opcional: sem ele, o motor usa o tempo típico dos mapas.
const URL_TABELA_DE_MAPAS = 'https://pokeidleguide.io/data/jogo/ritmo-do-jogo.json';
const CHAVE_TABELA = 'jogo/ritmo-do-jogo.json';
export async function carregarTabelaDeMapas({ armazem, buscar = fetch, agora = Date.now() }) {
  let texto = await doArmazem(armazem, CHAVE_TABELA, 24 * 3_600_000, agora);
  if (texto === null) {
    try {
      const r = await buscar(URL_TABELA_DE_MAPAS);
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      texto = await r.text();
      await armazem.gravar(CHAVE_TABELA, texto);
    } catch { /* sem rede: usa a cópia que já houver, mesmo velha */ }
  }
  if (texto === null) texto = (await armazem.ler(CHAVE_TABELA).catch(() => null))?.texto ?? null;
  if (texto === null) return null;
  try {
    const t = JSON.parse(texto);
    return t?.mapas && t?.hunts ? { mapas: t.mapas, hunts: t.hunts, faixa: t.faixa, versaoDoJogo: t.versaoDoJogo ?? null, geradoEm: t.geradoEm ?? null } : null;
  } catch { return null; }
}
