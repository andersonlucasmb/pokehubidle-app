/* global window, document */
// Relatório flutuante do PC: só desenha as linhas que a tela do app manda. Texto puro (nada vira HTML).
window.flutuante.aoDados((linhas) => {
  const ul = document.getElementById('linhas');
  ul.replaceChildren(...(Array.isArray(linhas) ? linhas : []).slice(0, 12).map((l) => {
    const li = document.createElement('li');
    li.textContent = String(l?.texto ?? '').slice(0, 120);
    if (['titulo', 'alerta', 'discreto'].includes(l?.classe)) li.className = l.classe;
    return li;
  }));
});
