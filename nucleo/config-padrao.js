// Configuração do núcleo que vale em qualquer plataforma. Cada casca completa o que é dela
// (o User-Agent do aparelho, onde guardar os dados, quem manda o ping).

import { ORIGEM, URL_PADRAO } from './protocolo.js';

export const CONFIG_PADRAO = Object.freeze({
  url: URL_PADRAO,
  origem: ORIGEM,
  // Intervalo entre a entrada de uma conta e a próxima.
  intervaloEntreContasMs: 3000,
  guardiao: { comandosPorMinuto: 10 },
});

export function montarConfig(proprio = {}) {
  return {
    ...CONFIG_PADRAO,
    ...proprio,
    guardiao: { ...CONFIG_PADRAO.guardiao, ...(proprio.guardiao ?? {}) },
    tempos: { ...(proprio.tempos ?? {}) },
  };
}
