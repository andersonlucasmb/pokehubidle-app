// Versões do PokeHubIdle: o que mudou em cada uma (Novidades) e a conferência de versão nova na página de
// versões do GitHub. O app só lê a última versão publicada e abre a página no navegador: baixar e instalar
// o APK é sempre você.

import { compararVersoes, novidadesAoAbrir } from '../novidades.js';

export { compararVersoes };

export const ULTIMA_VERSAO = 'https://api.github.com/repos/andersonlucasmb/pokehubidle-app/releases/latest';
export const PAGINA_VERSOES = 'https://github.com/andersonlucasmb/pokehubidle-app/releases';

// A mais nova primeiro. Toda versão do package.json precisa estar aqui (um teste confere).
export const NOVIDADES_APP = [
  {
    versao: '1.0.0',
    itens: [
      'Parar tudo no topo: nenhum comando sai para o jogo até você tocar em Retomar.',
      'Atividade, na aba Contas: os últimos 60 avisos, inclusive os que não viraram notificação.',
      'Detalhes da conta: caça ao vivo, bônus de XP, quando sobe de nível, chance de captura e de shiny.',
      'Planejar a ausência: quanto de bola, poção e revive a conta gasta em X horas e quanto falta comprar.',
      'Hunt melhor que a de agora: a cada 30 min o app confere e mostra no cartão; a troca é você quem faz.',
      'Automações do jogo (bola, poção e revive automáticos) pelo app, com a mesma regra do VIP do jogo.',
      'Aviso de versão nova, Novidades e Relatar um problema em Ajustes.',
    ],
  },
  { versao: '0.10.0', itens: ['Visual do hub do PC, com os seis temas, e a marca nova do app.'] },
  { versao: '0.9.0', itens: ['Inglês e espanhol, em Ajustes > Idioma.'] },
  { versao: '0.8.0', itens: ['Versão de PC no mesmo código.'] },
  { versao: '0.7.0', itens: ['Lives da Twitch e da Kick no celular.'] },
  { versao: '0.6.0', itens: ['Mercado: preços, ofertas, compra com Confirmar, loja de ouro, Finanças e simulador de anúncio.'] },
  { versao: '0.5.0', itens: ['Galeria, Torre, Guerra de Guilds, voto e relógios na aba Jogo.'] },
];

export const novidadesDoApp = (vista, atual) => novidadesAoAbrir(vista, atual, NOVIDADES_APP);

/**
 * Lê a resposta da última versão do GitHub. Só aceita a página do próprio projeto como destino.
 * → { versao, url } ou null.
 */
export function lerUltimaVersao(json) {
  const tag = String(json?.tag_name ?? '').trim();
  const versao = tag.replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+$/.test(versao)) return null;
  const html = String(json?.html_url ?? '');
  const url = html === PAGINA_VERSOES || html.startsWith(`${PAGINA_VERSOES}/`) ? html : PAGINA_VERSOES;
  return { versao, url };
}

/** Há versão nova? (só se a publicada for maior que a aberta) */
export const haVersaoNova = (atual, ultima) => !!ultima?.versao && compararVersoes(ultima.versao, atual) > 0;
