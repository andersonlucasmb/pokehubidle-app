// Armazém de textos do núcleo: guarda cópias (dados do jogo, preferências, históricos) por chave.
// Cada plataforma dá o seu: pasta no PC (adaptadores/node), armazenamento do app no Android.
// Interface: ler(chave) -> { texto, em } | null; gravar(chave, texto); apagar(chave); chaves(prefixo).
// Segredos (a sessão das contas) NUNCA passam por aqui: vão para o cofre da plataforma.

export function armazemNaMemoria(agora = () => Date.now()) {
  const dados = new Map();
  return {
    async ler(chave) { return dados.has(chave) ? { ...dados.get(chave) } : null; },
    async gravar(chave, texto) { dados.set(chave, { texto: String(texto), em: agora() }); },
    async apagar(chave) { dados.delete(chave); },
    async chaves(prefixo = '') { return [...dados.keys()].filter((k) => k.startsWith(prefixo)).sort(); },
  };
}

// Chave segura: só letras, números, - _ . e / entre partes; nada de .. nem barra inicial.
export function chaveValida(chave) {
  return typeof chave === 'string' && /^[\w.-]+(\/[\w.-]+)*$/.test(chave) && !chave.split('/').some((p) => p === '..' || p === '.');
}
