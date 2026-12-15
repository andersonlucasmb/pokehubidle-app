/* global document, localStorage, window */
// Tema da tela (os seis do hub do PC, mais o Automático). Roda no <head>, antes de desenhar, para não piscar.
// Automático (o padrão): segue o claro/escuro do celular ou do PC — escuro vira o PokeIdle escuro, claro o PokeIdle.
(() => {
  const TEMAS = ['auto', 'pokeidle', 'pokeidle-escuro', 'atual', 'campeonato', 'mistica', 'pokebola'];
  const escuro = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const valido = (t) => (TEMAS.includes(t) ? t : 'auto');
  const resolver = (t) => (t === 'auto' ? (escuro?.matches ? 'pokeidle-escuro' : 'pokeidle') : t);
  let escolhido = 'auto';
  try { escolhido = valido(localStorage.getItem('pokehub-tema')); } catch { /* sem armazenamento: vale o padrão */ }
  const aplicar = () => { document.documentElement.dataset.tema = resolver(escolhido); };
  aplicar();
  escuro?.addEventListener?.('change', () => { if (escolhido === 'auto') aplicar(); });
  window.TEMA = {
    lista: TEMAS,
    get atual() { return escolhido; },
    get aplicado() { return document.documentElement.dataset.tema; },
    mudar(t) {
      escolhido = valido(t);
      aplicar();
      try { localStorage.setItem('pokehub-tema', escolhido); } catch { /* vale até fechar */ }
      return escolhido;
    },
  };
})();
