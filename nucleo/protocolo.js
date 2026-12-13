// O "idioma" do jogo, conferido no cliente público pokeidle.io/app (versão 1.488.1, 25/11/2026).
// Regra de ouro: se a tela oficial não manda, o hub não manda.

export const VERSAO_CONFERIDA = '1.488.1';
export const URL_PADRAO = 'wss://pokeidle.io';
export const ORIGEM = 'https://pokeidle.io';

// A tela manda ping a cada 25 s.
export const PING_MS = 25_000;
// A tela confere a conexão a cada 10 s.
export const VIGIA_MS = 10_000;
// Antes do welcome: 40 s se o servidor já disse "vivo", senão 120 s.
export const LIMITE_SEM_WELCOME_VIVO_MS = 40_000;
export const LIMITE_SEM_WELCOME_MS = 120_000;
// Depois do welcome: 30 s sem mensagem de jogo derruba e reconecta.
export const LIMITE_SEM_JOGO_MS = 30_000;

// Mensagens que vêm só do gateway e não provam que o jogo está andando.
export const TIPOS_SO_DO_GATEWAY = new Set([
  'chat', 'chat.historico', 'chat.del', 'chat.fixadas', 'chat.fixada',
  'chat.interrompido', 'chat.aviso', 'shiny.captura', 'lendario.captura',
  'drop.raro', 'mg', 'pong', 'sessao.renovada',
]);

// Códigos de fechamento.
export const FECHOU_ABERTA_EM_OUTRO_LUGAR = 4001;
export const FECHOU_BLOQUEIO = 4003;
export const FECHOU_REINICIO_SERVIDOR = 1012;

// Alertas que chegam como { t: 'erro', chave } e o que o hub faz com cada um.
// 'parar' = não reconectar; o motivo aparece no painel.
export const ALERTAS = {
  'auth.contaBanida': 'banida',
  'auth.ipBanido': 'rede-banida',
  'auth.provedorBanido': 'rede-banida',
  'auth.sessaoInvalida': 'sessao-invalida',
  'auth.precisaLogin': 'sessao-invalida',
  'auth.contaExcluida': 'excluida',
  'conta.saiuDeTodos': 'sessao-invalida',
  'login.limiteOnlineIp': 'rede-cheia',
  'login.limiteOnlineIpLista': 'rede-cheia',
  'login.precisaNick': 'sem-nick',
};

// Espera antes de reconectar, com o mesmo formato da tela:
// 1ª tentativa: 0,8 a 2,5 s (1 a 15 s se o servidor reiniciou);
// depois, dobra a partir de 2 s até o teto de 30 s, sorteando entre metade e o teto.
export function esperaDeReconexao({ tentativa = 1, codigo = 0, aleatorio = Math.random } = {}) {
  const n = Math.max(1, Math.floor(Number(tentativa)) || 1);
  if (n === 1) {
    if (codigo === FECHOU_REINICIO_SERVIDOR) return Math.round(1000 + aleatorio() * 14_000);
    return Math.round(800 + aleatorio() * 1700);
  }
  const teto = Math.min(30_000, 2000 * 2 ** (n - 2));
  return Math.round(teto / 2 + aleatorio() * (teto / 2));
}

export const mensagemHello = ({ nick, token, dispositivo }) => ({
  t: 'hello', nick, token, delta: 1, dispositivo,
});
