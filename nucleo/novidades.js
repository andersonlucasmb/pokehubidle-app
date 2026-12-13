// Novidades de cada versão, para a janela "Novidades desta versão". Aparece sozinha uma vez, na primeira
// abertura depois de atualizar (o hub guarda a última versão vista em dados/versao-vista.json); na primeira
// instalação não aparece. Também abre pela barra lateral (Hub > Novidades).
// A versão mais nova fica no topo. Texto curto, do ponto de vista de quem usa o hub.

export const NOVIDADES = [
  {
    versao: '1.1.2',
    itens: [
      'Novo nome: PokeHubIdle (antes PokeIdle Hub), para não confundir o projeto com a marca do jogo. Dados, logins e configurações continuam onde estavam.',
      'Onde caçar? passa a contar o Prey de Spawn: a espécie da cartela pesa mais no XP e no ouro por abate, e a parada entre ondas se divide por mais selvagens.',
      'Lembrete de VPN: se a internet estiver saindo por uma VPN ou um proxy (o jogo bloqueia), o hub avisa e mostra um alerta no rodapé. Ele só avisa: nunca mexe na VPN.',
      'Cartão da conta: o bônus de XP somado com cada parte, quando chegam o próximo nível do treinador e do pokémon e a próxima hunt, e a hunt melhor que a de agora (a troca é sua, em Onde caçar).',
      'Conta online sem abates há 10 min vira aviso: pokémon desmaiado sem revive, falta de poção ou hunt travada.',
      'Lives: meta de pontos por canal em Pontos por dia, o último resgate ao lado do título e a memória da Twitch e da Kick no rodapé.',
      'Poções e bolas: Planejar a ausência mostra quanto de cada item a conta gasta em X horas e quanto falta comprar.',
      'Apoie: a chave Pix agora é o e-mail andersonlucasmb@gmail.com.',
    ],
  },
  {
    versao: '1.1.1',
    itens: [
      'Lives sem imagem (em teste, ligado): o player de cada live continua tocando escondido, porque é ele que conta como assistindo, mas o vídeo não é mais desenhado na janela. O botão Ver vídeo, em cada telinha, mostra a imagem só daquela live. Para voltar ao jeito antigo: Lives > Opções > Lives sem imagem.',
      'Kick em 160p: o seletor de qualidade da Kick passou a valer. O hub escolhe a qualidade no player da Kick (160p por padrão); em Auto, a própria Kick decide.',
    ],
  },
  {
    versao: '1.1.0',
    itens: [
      'Bateria de testes de desempenho, bugs e visual: 10 min com as janelas abrindo e fechando sem parar, sem vazamento de memória (núcleo estável em ~155 MB, tela em ~145 MB) e com processador abaixo de 3%; tela conferida em 7 tamanhos, 2 temas e 3 idiomas.',
      'Correções: o "Como funciona" das lives aparecia vazio em telas baixas; o Precificar não contava o refino na nota do pokémon (a nota e o preço sugerido ficavam abaixo do que o jogo mostra); um aviso podia tentar mexer no ícone da bandeja depois de o hub fechar.',
      'Precificar meus pokémon: os pokémon travados na Coleção aparecem marcados (destrave no jogo antes de anunciar).',
    ],
  },
  {
    versao: '1.0.10',
    itens: [
      'Aviso das compras feitas pelo hub: compra feita, feita em parte, perdida no sorteio, recusada ou sem resposta (Preferências > Avisos).',
      'Visão geral: o cartão de cada conta mostra as capturas da sessão (passe o mouse para ver por hora e os shinies).',
    ],
  },
  {
    versao: '1.0.9',
    itens: [
      'Precificar meus pokémon (Mercado): o preço sugerido para anunciar cada pokémon da conta que pode ir ao Mercado, em ouro e em gemas, com a faixa da venda rápida até o mais alto, quanto você recebe sem a taxa e a raridade da nota.',
      'Z-Move e golpe em área: os pokémon com esses golpes mostram também o valor "com os discos" (o sugerido mais o preço do disco de cada golpe no Mercado), porque as vendas do jogo não dizem se o pokémon tinha esses golpes.',
      'Tendências de preço (Mercado): vendas por dia, preço típico e se o preço da espécie está subindo ou caindo, comparando pokémon de nota parecida, com a linha das últimas 4 semanas.',
      'Simular anúncio (Mercado): digite o preço e veja a taxa do jogo (com as faixas em gemas), a diária do anúncio de pokémon e quanto sobra. Ou digite quanto quer receber e o hub diz por quanto anunciar.',
    ],
  },
  {
    versao: '1.0.8',
    itens: [
      'Finanças (barra lateral): Extrato com o que entrou e saiu de ouro, gemas e diamantes por conta e por dia (caça, vendas no Mercado e ao NPC, loja de ouro, compras no Mercado, diamantes do voto e do Discord), Lucro realizado das revendas e Comparar contas lado a lado.',
      'Shiny e drops raros (Sua conta): a galeria de cada shiny capturado, shiny de ovo e drop raro, com data, conta e hunt.',
      'Meta de ouro: em Conta > Resumo, "Ouro até" diz quando a conta chega lá no lucro por hora de agora (ouro da caça menos poções, revives e bolas).',
      'Mercado: o aviso de item abaixo do alvo ou de oferta abre a compra já preenchida, e há um aviso novo de pokémon da vitrine por ganho na revenda ou nota final. A compra continua saindo só do seu clique em Confirmar.',
      'Mercado: pedra comprada no Mercado fica presa na conta (o jogo não deixa anunciar de novo). O hub tirou o "ganho na revenda" das pedras e não avisa mais oferta de pedra como revenda.',
      'Versão portátil: o botão de atualização baixa o portátil novo para a mesma pasta, confere o SHA-256 publicado pelo GitHub e abre a versão nova.',
      'Ícones de reserva: quando o ícone de um pokémon não carrega do jogo, o hub usa o sprite do projeto aberto PokeAPI (pelo número da Pokédex). Os ícones do jogo vêm sempre primeiro; desligue em Preferências > Aparência.',
    ],
  },
  {
    versao: '1.0.7',
    itens: [
      'Comprar no Mercado da Comunidade pelo hub: em Mercado, o botão Comprar abre a compra de um anúncio da vitrine de pokémon ou a compra em quantidade de um item (o jogo junta os anúncios mais baratos e mostra o total antes). Você escolhe a conta e confirma; o hub nunca compra sozinho no Mercado.',
      'Compras em Gemas ficam desligadas até você ligar em Preferências > Compras. Anúncio em retenção espera o contador zerar, e o hub avisa quando o vendedor é uma conta sua (a compra não se desfaz).',
      'Comprar agora na loja de ouro: na aba Poções e bolas da conta, escolha a poção, o revive ou a pokébola e a quantidade, e confirme.',
      'Diamantes do Discord: na aba Discord da conta, cole o código do #reedem-codes (tag IDLE ou convites) e resgate naquela conta. O hub mostra o que o jogo respondeu e como está a tag IDLE. O hub não entra no seu Discord.',
    ],
  },
  {
    versao: '1.0.6',
    itens: [
      'Visão geral preenche a tela: com 4 contas os cartões ficam em 2 × 2 e ocupam a coluna inteira, com o pokémon e os números maiores.',
      'Topo da conta arrumado: os níveis e as moedas ficam na mesma faixa do nome, à direita, sem sobrar espaço vazio. Em janelas estreitas descem para a linha de baixo ocupando a largura toda.',
    ],
  },
  {
    versao: '1.0.5',
    itens: [
      'Visão geral das contas: um mini aparelho por conta, lado a lado (botão Visão geral ou Ctrl G). Desligada, a tela volta a ser a de sempre.',
      'Moedas no topo da conta: ouro, diamantes e gemas, com quanto mudou desde que o hub abriu.',
      'Histórico de 7, 30 e 90 dias na janela da conta: XP, ouro, capturas, horas online, o desempenho de cada hunt e as quedas.',
      'Meus pokémons para farm: a melhor hunt de cada pokémon da conta em XP/h e ouro/h, com filtro por elemento.',
      'Avisos também no Telegram, e o ícone do jogo no aviso de shiny e de drop raro (Discord e Telegram).',
      'Atalhos de teclado (F1 mostra a lista) e o "Como funciona" virou um ícone ⓘ que abre um popup.',
      'Janelas com o mesmo visual retrô da tela inicial, e o link de indicação no Apoie.',
    ],
  },
  {
    versao: '1.0.4',
    itens: [
      'Níveis no topo da conta: o treinador e o pokémon que está caçando, com a barra do nível atual.',
      'Avisos por conta: um número em cima da aba de cada conta mostra os avisos novos dela. Clique no número para ver só os daquela conta.',
      'Habilidades do Inicial: os abates até o Ao2 e o TM na janela da conta, com aviso quando cada um liberar.',
      'Onde caçar conta o Ao2 do inicial: 2 alvos por golpe, fora da Outland.',
      'Planejar nível mostra a equipe pelo XP Share: 5% do XP do pokémon de batalha, ou 10% com o Exp. Share.',
    ],
  },
  {
    versao: '1.0.3',
    itens: [
      'Passe de Batalha: última chamada às 23:00 para as contas que ainda não resgataram o dia (a trilha volta ao Dia 1 à meia-noite).',
      'Novidades desta versão: esta janela, que aparece uma vez depois de cada atualização.',
      'Relatar um problema: gera um relatório de erro sem senhas, sessões, webhook ou nicks, para anexar no GitHub.',
      'Correção: marcar ou desmarcar uma live como inscrita não dá mais erro na tela.',
    ],
  },
  {
    versao: '1.0.2',
    itens: [
      'Passe Premium por conta: a janela do Passe mostra quais contas têm, até quando e até que dia da trilha ele cobre.',
      'Aviso 24 h antes de o Passe Premium acabar. O hub nunca compra: renovar é no jogo.',
      'Correção: o Passe Premium não conta mais como VIP (bônus de XP, relógio do VIP e selo "sem VIP").',
    ],
  },
  {
    versao: '1.0.1',
    itens: [
      'Passe de Batalha: a trilha de cada conta, o prêmio de hoje e os próximos baús.',
      'Resgatar sozinho (desligado até você ligar): pega o prêmio do dia e avisa o que veio.',
    ],
  },
  {
    versao: '1.0.0',
    itens: [
      'Primeira versão publicada no GitHub, com instalador e atualização automática.',
      'Barra lateral, Atividade, Pontos das lives, Objetivos, Votar, Monitor e relatório flutuante.',
      'Avisos também no Discord (opcional) e as opções de Leveza para deixar o hub mais leve.',
    ],
  },
];

function partes(v) {
  return String(v ?? '').replace(/^v/, '').split('.').map((x) => parseInt(x, 10) || 0);
}

/** -1, 0 ou 1, comparando "1.2.3" com "1.10.0". */
export function compararVersoes(a, b) {
  const x = partes(a);
  const y = partes(b);
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const d = (x[i] ?? 0) - (y[i] ?? 0);
    if (d) return d > 0 ? 1 : -1;
  }
  return 0;
}

/**
 * O que mostrar ao abrir. `vista`: a última versão vista (null na primeira instalação). `atual`: a versão aberta.
 * → { mostrar: [{ versao, itens }], gravar: versão a guardar como vista }
 * Primeira instalação: nada a mostrar (só grava). Voltou para uma versão mais velha: nada, e grava a atual.
 */
export function novidadesAoAbrir(vista, atual, lista = NOVIDADES) {
  if (!atual) return { mostrar: [], gravar: null };
  if (!vista || compararVersoes(atual, vista) <= 0) return { mostrar: [], gravar: compararVersoes(atual, vista ?? '0') === 0 ? null : atual };
  return { mostrar: lista.filter((n) => compararVersoes(n.versao, vista) > 0 && compararVersoes(n.versao, atual) <= 0), gravar: atual };
}
