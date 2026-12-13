// Lembretes do dia que o jogo não avisa sozinho (Wiki do jogo):
//   Prey: às 18:00 de Brasília as cartelas voltam aos "?" e a roletada grátis volta (junto, vira o tipo do
//         Dia Sazonal e o prêmio dos bosses gira). O estado que o hub recebe não traz o Prey, então o
//         lembrete é pela hora: um por dia, das 18:00 à meia-noite.
//   Passe de Batalha: um resgate por dia; o dia vira à meia-noite de Brasília e, se faltar um dia, a trilha
//         volta ao Dia 1. O estado traz o dia do último resgate (passe.ultimo, em dias desde 1970): às 20:00 o hub
//         lembra só as contas que ainda não resgataram hoje, e às 23:00 dá a última chamada para quem ainda
//         não resgatou (uma hora antes de a trilha voltar ao Dia 1). Sem esse campo, lembra assim mesmo.
// Brasília não tem horário de verão: UTC−3 o ano todo.

export const FUSO_BRASILIA_MS = -3 * 3_600_000;
const HORA = 3_600_000;
const DIA = 24 * HORA;

/** Dia de Brasília (AAAA-MM-DD) e a hora do dia (0–24, com fração) num instante. */
export function emBrasilia(t = Date.now()) {
  const local = t + FUSO_BRASILIA_MS;
  return { dia: new Date(local).toISOString().slice(0, 10), hora: (((local % DIA) + DIA) % DIA) / HORA };
}

/** Número do dia (dias desde 1/1/1970) em Brasília: é como o jogo guarda o último resgate do Passe (passe.ultimo). */
export function numeroDoDia(t = Date.now()) {
  return Math.floor((t + FUSO_BRASILIA_MS) / DIA);
}

/** Instante da próxima meia-noite de Brasília (o fim do dia do Passe). */
export function proximaMeiaNoite(t = Date.now()) {
  const local = t + FUSO_BRASILIA_MS;
  return Math.floor(local / DIA) * DIA + DIA - FUSO_BRASILIA_MS;
}

export const PREY_HORA = 18;
export const PASSE_HORA = 20;
export const PASSE_ULTIMA_HORA = 23;

/**
 * Condições para o Vigia. `contas`: [{ nick, nivel, tipoDoDia }] das contas online.
 * A chave leva o dia: cada lembrete sai uma vez por dia, e o do dia seguinte arma sozinho.
 */
export function lembretesDoDia({ contas = [], agora = Date.now() }) {
  const c = [];
  if (!contas.length) return c;
  const { dia, hora } = emBrasilia(agora);
  const nomes = (lista) => (lista.length <= 2 ? lista.map((x) => x.nick).join(' e ') : `${lista.length} contas`);

  const tipo = contas.find((x) => x.tipoDoDia)?.tipoDoDia;
  c.push({
    chave: `prey:${dia}`, tipo: 'prey', ativo: hora >= PREY_HORA, esperarMs: 0,
    titulo: 'Prey: cartela grátis do dia',
    texto: `Virou às 18:00: a roletada grátis do Prey voltou${contas.length > 1 ? ` em ${nomes(contas)}` : ''}.${tipo ? ` Tipo do dia: ${tipo}.` : ''} Escolha uma espécie da hunt em que você caça.`,
    alvo: 'hub',
  });

  // Passe: libera no nível 10 do treinador; quem já resgatou hoje fica de fora.
  const hoje = numeroDoDia(agora);
  const comPasse = contas.filter((x) => !(Number(x.nivel) < 10) && !(Number(x.passeUltimo) >= hoje));
  const dia1 = comPasse.length === 1 && Number(comPasse[0].passeDegrau) > 0 ? ` Você está no Dia ${comPasse[0].passeDegrau} da trilha.` : '';
  if (comPasse.length) {
    c.push({
      chave: `passe:${dia}`, tipo: 'passe', ativo: hora >= PASSE_HORA && hora < PASSE_ULTIMA_HORA, esperarMs: 0,
      titulo: 'Passe de Batalha: resgate de hoje',
      texto: `Ainda não resgatou hoje${comPasse.length > 1 ? ` (${nomes(comPasse)})` : ''}: resgate antes da meia-noite, porque faltar um dia volta a trilha ao Dia 1.${dia1}`,
      alvo: 'hub',
    });
    // Última chamada: a trilha volta ao Dia 1 à meia-noite se faltar o resgate de hoje.
    const sequencia = comPasse.filter((x) => Number(x.passeDegrau) > 1);
    c.push({
      chave: `passe-ultima:${dia}`, tipo: 'passe', ativo: hora >= PASSE_ULTIMA_HORA, esperarMs: 0,
      titulo: 'Passe de Batalha: última chamada',
      texto: `Falta 1 hora para o dia virar e ${comPasse.length > 1 ? `${nomes(comPasse)} ainda não resgataram` : `${comPasse[0].nick} ainda não resgatou`} o Passe de hoje.${sequencia.length ? ' Se passar da meia-noite, a trilha volta ao Dia 1.' : ''}`,
      alvo: 'passe',
    });
  }
  return c;
}
