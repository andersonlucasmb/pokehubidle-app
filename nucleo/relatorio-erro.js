// Relatório de erro para anexar num problema (issue) no GitHub. Vai para um arquivo de texto que você mesmo
// salva e anexa: o hub não envia nada sozinho. Antes de sair, a janela mostra o texto inteiro.
//
// Nunca entra: sessões das contas (token), senhas, cookies, o endereço do webhook do Discord, e-mails, o seu
// usuário do Windows/Linux nos caminhos, endereços com parâmetros, nem os nicks (viram "Conta 1", "Conta 2"...).
// Entra: versão do hub, modo (instalado, portátil, .bat), sistema, situação de cada conta (sem o nick),
// as preferências sem nenhum campo secreto e as últimas linhas do registro do hub, já limpas.

const CHAVE_SECRETA = /token|senha|password|cookie|sess(ao|ion)|secret|segredo|auth|webhook|chave|credencia|apikey|api_key/i;

function escaparRegex(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Tira do texto tudo o que pode identificar você ou dar acesso às contas. `nicks`: os nicks das contas. */
export function limparTexto(texto, nicks = []) {
  let s = String(texto ?? '');
  s = s.replace(/https?:\/\/(?:[\w-]+\.)?discord(?:app)?\.com\/api\/webhooks\/\S+/gi, '[webhook removido]');
  s = s.replace(/("?(?:token|senha|password|cookie|secret|auth\w*|webhook)"?\s*[:=]\s*)("[^"]*"|\S+)/gi, '$1[removido]');
  s = s.replace(/\bBearer\s+\S+/gi, 'Bearer [removido]');
  s = s.replace(/(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g, '$1?[removido]');
  s = s.replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g, '[e-mail removido]');
  s = s.replace(/([A-Za-z]:[\\/]+Users[\\/]+)[^\\/\s"']+/gi, '$1[usuário]');
  s = s.replace(/(\/(?:home|Users)\/)[^/\s"']+/g, '$1[usuário]');
  // Sequência longa de letras e números misturados (token, chave, hash): fora.
  s = s.replace(/[A-Za-z0-9_\-+=.]{24,}/g, (m) => (/\d/.test(m) && /[A-Za-z]/.test(m) ? '[removido]' : m));
  const lista = [...new Set(nicks.filter((n) => typeof n === 'string' && n.trim().length >= 2))].sort((a, b) => b.length - a.length);
  for (const n of lista) {
    const i = nicks.indexOf(n) + 1;
    s = s.replace(new RegExp(`(^|[^\\p{L}\\p{N}_])${escaparRegex(n)}(?=$|[^\\p{L}\\p{N}_])`, 'giu'), `$1Conta ${i}`);
  }
  return s;
}

/** Cópia das preferências sem nenhum campo secreto; os textos passam pela limpeza. */
export function prefsSemSegredos(obj, nicks = [], fundo = 0) {
  if (fundo > 8) return '[...]';
  if (Array.isArray(obj)) return obj.slice(0, 50).map((v) => prefsSemSegredos(v, nicks, fundo + 1));
  if (obj && typeof obj === 'object') {
    const r = {};
    for (const [k, v] of Object.entries(obj)) {
      if (CHAVE_SECRETA.test(k)) { r[k] = v == null || v === '' ? v : '[removido]'; continue; }
      r[limparTexto(k, nicks)] = prefsSemSegredos(v, nicks, fundo + 1);
    }
    return r;
  }
  return typeof obj === 'string' ? limparTexto(obj, nicks) : obj;
}

/**
 * Monta o texto do relatório.
 * { versao, modo, sistema, electron, node, idioma, contas: [{ nick, status, nivel }], prefs, registros: [linhas, a mais nova primeiro], agora }
 */
export function montarRelatorio({ versao, modo, sistema, electron, node, idioma, contas = [], prefs = {}, registros = [], agora = Date.now() }) {
  const nicks = contas.map((c) => c.nick);
  const linhas = [
    'Relatório de erro do PokeHubIdle',
    `Gerado em: ${new Date(agora).toISOString()}`,
    '',
    '== Versão e sistema ==',
    `Hub: ${versao ?? '?'} (${modo ?? '?'})`,
    `Sistema: ${sistema ?? '?'}`,
    `Electron: ${electron ?? '?'} · Node: ${node ?? '?'}`,
    `Idioma da tela: ${idioma ?? '?'}`,
    '',
    '== Contas (sem os nicks) ==',
    ...(contas.length ? contas.map((c, i) => `Conta ${i + 1}: ${c.status ?? '?'}${c.nivel != null ? ` · nível ${c.nivel}` : ''}`) : ['(nenhuma conta)']),
    '',
    '== Preferências (sem campos secretos) ==',
    JSON.stringify(prefsSemSegredos(prefs, nicks), null, 1),
    '',
    `== Registro do hub (últimas ${Math.min(registros.length, 200)} linhas, a mais nova primeiro) ==`,
    ...registros.slice(0, 200).map((l) => limparTexto(l, nicks)),
    '',
    'Este arquivo não tem sessões, senhas, cookies, webhook, e-mails nem nicks. Confira antes de anexar.',
  ];
  return linhas.join('\n');
}

/** Nome sugerido para o arquivo: relatorio-pokeidle-hub-AAAAMMDD-HHMM.txt (hora local). */
export function nomeDoRelatorio(agora = new Date()) {
  const d = agora instanceof Date ? agora : new Date(agora);
  const p = (n) => String(n).padStart(2, '0');
  return `relatorio-pokeidle-hub-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.txt`;
}
