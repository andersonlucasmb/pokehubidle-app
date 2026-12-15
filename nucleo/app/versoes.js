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
    versao: '1.3.0',
    itens: [
      'Pokémon à venda: a vitrine do Mercado com a nota na evolução final e o ganho na revenda, com filtros e compra só no seu toque.',
      'Precificar meus pokémon: preço sugerido em ouro e gemas, a faixa, quanto você recebe e quando evoluir compensa.',
      'Tendências de preço: vendas por dia, preço típico e se está subindo ou caindo.',
    ],
  },
  {
    versao: '1.2.0',
    itens: [
      'Objetivos do dia e da semana, marcados por conta, na aba Jogo (zeram sozinhos e avisam 1 h antes).',
      'Histórico de 7, 30 e 90 dias e as quedas, Meta de ouro e diamantes do Discord nos Detalhes da conta.',
      'Finanças: lucro realizado das revendas, 90 dias e Comparar contas.',
      'Avisos também no Discord (webhook) e no Telegram (bot), com os segredos cifrados no aparelho.',
    ],
  },
  {
    versao: '1.1.0',
    itens: [
      'Telinha da conta, como no hub: o que está enfrentando agora, as últimas lutas e o brilho do shiny.',
      'Cartão da conta no formato da coluna do hub: nível do treinador e do pokémon, moedas, estoque e números por hora.',
      'Versão de PC no layout do hub: contas no topo, menu de ícones, Lives ao lado da conta e barra de baixo.',
      'Tema Automático (o padrão): claro ou escuro, como o celular ou o PC.',
    ],
  },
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
