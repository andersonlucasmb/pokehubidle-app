/* global window, document, location, localStorage, NodeFilter, MutationObserver */
// Idiomas da tela: português (o texto original), inglês e espanhol. Veio do hub do PC (app/janela/i18n.js).
// A tradução acontece na própria página: todo texto que aparece (e os títulos, rótulos de leitor de tela e
// placeholders) passa por aqui, inclusive o que a tela reescreve a cada segundo. Os números de uma frase
// ("Faltam 1.240 pontos") viram {n} na busca e voltam no lugar, já no formato do idioma.
// Nomes do jogo (pokémon, itens, nicks, canais) ficam como estão: ou não estão no dicionário, ou estão
// dentro de um elemento com translate="no".
// O dicionário fica em i18n-dicionario.js (window.I18N_DICIONARIO = { en: {...}, es: {...} }).
(() => {
  const parametros = new URLSearchParams(location.search);
  const IDIOMAS = ['pt', 'en', 'es'];
  // No app: o idioma escolhido em Ajustes (guardado no aparelho) ou, sem escolha, o do sistema.
  const guardado = (() => { try { return localStorage.getItem('pokehub-idioma'); } catch { return null; } })();
  const doSistema = String(navigator.language || '').slice(0, 2).toLowerCase();
  let idioma = IDIOMAS.includes(parametros.get('idioma')) ? parametros.get('idioma')
    : IDIOMAS.includes(guardado) ? guardado : IDIOMAS.includes(doSistema) ? doSistema : 'pt';
  const coleta = parametros.get('coleta') === '1';
  const faltas = new Map(); // frase normalizada -> exemplo (modo coleta)

  const NUMERO = /\d+(?:[.,:]\d+)*/g;
  const TEM_LETRA = /[A-Za-zÀ-ÿ]{2,}/;

  // "Faltam 1.240 pontos em 2 h 05" -> { chave: "Faltam {n} pontos em {n} h {n}", numeros: ["1.240", "2", "05"] }
  function normalizar(texto) {
    const numeros = [];
    const chave = texto.replace(NUMERO, (m) => { numeros.push(m); return '{n}'; });
    return { chave, numeros };
  }

  // Número no formato do idioma: em inglês o separador de milhar é a vírgula e o decimal, o ponto.
  function numeroNoIdioma(n) {
    if (idioma !== 'en') return n;
    if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(n) || /^\d+,\d+$/.test(n)) return n.replace(/\./g, '\u0001').replace(/,/g, '.').replace(/\u0001/g, ',');
    return n;
  }

  const dicionario = () => (window.I18N_DICIONARIO ?? {})[idioma] ?? {};
  // Chaves com {*} (um pedaço livre, como o nome de um canal) viram expressão regular, montada uma vez.
  const regexDe = new Map();
  function chavesLivres(d) {
    let lista = regexDe.get(d);
    if (!lista) {
      lista = Object.keys(d).filter((k) => k.includes('{*}')).map((k) => {
        const partes = k.split(/(\{\*\}|\{n\})/);
        const fonte = partes.map((p) => (p === '{*}' ? '(.+?)' : p === '{n}' ? '(\\d+(?:[.,:]\\d+)*)' : p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))).join('');
        return { k, re: new RegExp(`^${fonte}$`), tipos: partes.filter((p) => p === '{*}' || p === '{n}') };
      });
      regexDe.set(d, lista);
    }
    return lista;
  }

  const cache = new Map();
  function traduzirFrase(frase, nivel = 0) {
    if (idioma === 'pt') return frase;
    // só número (um saldo, um total): em inglês troca os separadores; no espanhol fica igual ao português
    if (!TEM_LETRA.test(frase)) return idioma === 'en' ? frase.replace(NUMERO, numeroNoIdioma) : frase;
    const chaveCache = `${idioma}|${frase}`;
    if (cache.has(chaveCache)) return cache.get(chaveCache);
    const d = dicionario();
    const { chave, numeros } = normalizar(frase);
    let saida = null;
    if (Object.hasOwn(d, chave)) {
      let i = 0;
      saida = d[chave].replace(/\{n\}/g, () => numeroNoIdioma(numeros[i++] ?? ''));
    } else {
      for (const { k, re, tipos } of chavesLivres(d)) {
        const m = re.exec(frase);
        if (!m) continue;
        const pedacos = { livre: [], num: [] };
        tipos.forEach((t, j) => (t === '{*}' ? pedacos.livre : pedacos.num).push(m[j + 1]));
        let a = 0; let b = 0;
        // o pedaço livre também é traduzido (um tipo, "Captura", outro trecho conhecido); nomes ficam como estão
        const livre = (x) => (nivel < 3 ? traduzirFrase(x ?? '', nivel + 1) : x ?? '');
        saida = d[k].replace(/\{\*\}|\{n\}/g, (t) => (t === '{*}' ? livre(pedacos.livre[a++]) : numeroNoIdioma(pedacos.num[b++] ?? '')));
        break;
      }
    }
    if (saida == null) {
      if (coleta && nivel === 0 && !faltas.has(chave)) faltas.set(chave, frase);
      saida = frase;
    }
    if (cache.size > 20_000) cache.clear();
    cache.set(chaveCache, saida);
    return saida;
  }

  // Mantém os espaços das pontas (o texto de um nó muitas vezes é " pontos" ou "Faltam ").
  function traduzir(texto) {
    if (texto == null) return texto;
    const s = String(texto);
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    if (!m[2]) return s;
    return m[1] + traduzirFrase(m[2]) + m[3];
  }

  // ---------- a página ----------
  const ATRIBUTOS = ['title', 'aria-label', 'placeholder', 'alt'];
  const original = new WeakMap(); // nó de texto -> { pt, trad }
  const originalAttr = new WeakMap(); // elemento -> { [attr]: { pt, trad } }
  let ocupado = false;
  const semTraducao = (el) => !!el?.closest?.('[translate="no"], script, style, textarea, code');

  function traduzirTexto(no) {
    if (semTraducao(no.parentElement)) return;
    const reg = original.get(no);
    const atual = no.data;
    const pt = reg && atual === reg.trad ? reg.pt : atual;
    const trad = traduzir(pt);
    original.set(no, { pt, trad });
    if (trad !== atual) no.data = trad;
  }

  function traduzirAtributos(el) {
    if (semTraducao(el)) return;
    let regs = originalAttr.get(el);
    for (const a of ATRIBUTOS) {
      if (!el.hasAttribute(a)) continue;
      const atual = el.getAttribute(a);
      const reg = regs?.[a];
      const pt = reg && atual === reg.trad ? reg.pt : atual;
      const trad = traduzir(pt);
      if (!regs) { regs = {}; originalAttr.set(el, regs); }
      regs[a] = { pt, trad };
      if (trad !== atual) el.setAttribute(a, trad);
    }
  }

  function traduzirArvore(raiz) {
    if (raiz.nodeType === 3) { traduzirTexto(raiz); return; }
    if (raiz.nodeType !== 1 && raiz.nodeType !== 9 && raiz.nodeType !== 11) return;
    if (raiz.nodeType === 1) traduzirAtributos(raiz);
    const w = document.createTreeWalker(raiz, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) traduzirTexto(n); else traduzirAtributos(n);
    }
  }

  const observador = new MutationObserver((lista) => {
    if (ocupado) return;
    ocupado = true;
    try {
      for (const m of lista) {
        if (m.type === 'characterData') traduzirTexto(m.target);
        else if (m.type === 'attributes') traduzirAtributos(m.target);
        else for (const n of m.addedNodes) traduzirArvore(n);
      }
    } finally {
      observador.takeRecords(); // as mudanças que a própria tradução fez não voltam para cá
      ocupado = false;
    }
  });

  function ligar() {
    document.documentElement.lang = idioma === 'pt' ? 'pt-BR' : idioma;
    if (idioma !== 'pt' || coleta) {
      traduzirArvore(document.body);
      observador.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
    }
    document.title = traduzir(document.title);
  }

  function mudar(novo) {
    if (!IDIOMAS.includes(novo) || novo === idioma) return;
    idioma = novo;
    try { localStorage.setItem('pokehub-idioma', novo); } catch { /* sem armazenamento: vale até fechar */ }
    cache.clear();
    observador.disconnect();
    // volta tudo ao português guardado e traduz de novo
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      if (n.nodeType === 3) { const r = original.get(n); if (r && n.data === r.trad) n.data = r.pt; original.delete(n); }
      else { const regs = originalAttr.get(n); if (regs) for (const [a, r] of Object.entries(regs)) if (n.getAttribute(a) === r.trad) n.setAttribute(a, r.pt); originalAttr.delete(n); }
    }
    ligar();
  }

  window.I18N = {
    get idioma() { return idioma; },
    // locale para números e datas formatados pelo código (toLocaleString)
    get locale() { return idioma === 'en' ? 'en-US' : idioma === 'es' ? 'es-ES' : 'pt-BR'; },
    t: traduzir,
    mudar,
    faltas: () => [...faltas.entries()].map(([chave, exemplo]) => ({ chave, exemplo })),
    normalizar,
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ligar); else ligar();
})();
