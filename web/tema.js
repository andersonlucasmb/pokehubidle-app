/* global document, localStorage, window */
// Tema da tela (os seis do hub do PC). Roda no <head>, antes de desenhar, para não piscar outro tema.
(() => {
  const TEMAS = ['pokeidle', 'pokeidle-escuro', 'atual', 'campeonato', 'mistica', 'pokebola'];
  const valido = (t) => (TEMAS.includes(t) ? t : 'pokeidle');
  let guardado = null;
  try { guardado = localStorage.getItem('pokehub-tema'); } catch { /* sem armazenamento: vale o padrão */ }
  document.documentElement.dataset.tema = valido(guardado);
  window.TEMA = {
    lista: TEMAS,
    get atual() { return document.documentElement.dataset.tema; },
    mudar(t) {
      const novo = valido(t);
      document.documentElement.dataset.tema = novo;
      try { localStorage.setItem('pokehub-tema', novo); } catch { /* vale até fechar */ }
      return novo;
    },
  };
})();
