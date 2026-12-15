// Avisos no Discord por webhook: você cria o webhook num canal seu (Configurações do canal > Integrações >
// Webhooks) e cola o endereço no hub. O endereço é uma senha (quem tem, posta no canal): fica no cofre,
// cifrado, e nunca aparece na tela nem no registro. Sem Electron: o envio recebe o `fetch` de fora.
// Vai o título, o texto e, no shiny e no drop raro, o ícone do jogo; mensagem privada vai sem o conteúdo.

const HOSTS = new Set(['discord.com', 'discordapp.com', 'ptb.discord.com', 'canary.discord.com']);
export const INTERVALO_MS = 2_000; // no máximo um envio a cada 2 s (o Discord limita ~30/min por webhook)
export const FILA_MAX = 30;

/** Endereço de webhook do Discord válido? (https, host do Discord, /api/webhooks/<id>/<token>) */
export function webhookValido(url) {
  try {
    const u = new URL(String(url ?? '').trim());
    return u.protocol === 'https:' && HOSTS.has(u.hostname) && !u.username && !u.password && !u.port
      && /^\/api(\/v\d+)?\/webhooks\/\d{5,25}\/[\w-]{20,120}\/?$/.test(u.pathname) && !u.search && !u.hash;
  } catch {
    return false;
  }
}

/** Só o começo e o fim do id, para mostrar que há um webhook salvo sem mostrar o endereço. */
export function mascararWebhook(url) {
  if (!webhookValido(url)) return null;
  const id = new URL(url).pathname.split('/').filter(Boolean).at(-2) ?? '';
  return `webhook …${id.slice(-4)}`;
}

const COR = { shiny: 0xf0a830, drop: 0x9b6dff, venda: 0x3fb27f, mensagem: 0x4aa3df, conta: 0xd9453b, lives: 0xd9453b, voto: 0x3fb27f, objetivos: 0xf0a830 };
// Tira menções e marcação: o aviso nunca chama @everyone nem ninguém.
const limpar = (s, max) => String(s ?? '').replace(/@/g, '@​').replace(/[`*_~|>]/g, '').slice(0, max);

/** Corpo do POST para o webhook. */
export function mensagemDoAviso(aviso) {
  return {
    username: 'PokeHubIdle',
    allowed_mentions: { parse: [] },
    embeds: [{ title: limpar(aviso.titulo, 240), description: limpar(aviso.texto, 1800) || undefined, color: COR[aviso.tipo] ?? 0x16292c, timestamp: new Date(aviso.em ?? Date.now()).toISOString() }],
  };
}

/** Fila com intervalo mínimo entre envios. `fetch(url, opts)` e `log(texto)` vêm de fora. */
export class EnvioDiscord {
  constructor({ fetch, log = () => {}, agora = () => Date.now(), esperar = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    this.fetch = fetch;
    this.log = log;
    this.agora = agora;
    this.esperar = esperar;
    this.fila = [];
    this.rodando = false;
    this.ultimoEnvio = 0;
    this.pausaAte = 0;
  }

  /** Põe na fila; devolve false se o endereço é inválido ou a fila está cheia. */
  enviar(url, aviso, imagem = null) {
    if (!webhookValido(url)) return false;
    if (this.fila.length >= FILA_MAX) return false;
    this.fila.push({ url, corpo: mensagemDoAviso(aviso), imagem });
    this.rodar();
    return true;
  }

  /** Envia já (o botão de teste) e devolve { ok, status }. */
  async testar(url) {
    if (!webhookValido(url)) return { ok: false, erro: 'Endereço inválido: copie o "URL do webhook" no Discord.' };
    return this.postar(url, mensagemDoAviso({ tipo: 'teste', titulo: 'Teste do PokeHubIdle', texto: 'Os avisos do hub vão chegar aqui.' }));
  }

  // Com imagem (o ícone do pokémon ou do item, tirado do próprio jogo): vai anexada e aparece no canto do aviso.
  async postar(url, corpo, imagem = null) {
    try {
      let r;
      if (typeof imagem === 'string' && /^https:\/\//.test(imagem)) {
        // Imagem por endereço público (o sprite do PokeAPI): o próprio Discord busca; nada é baixado aqui.
        const comFoto = { ...corpo, embeds: corpo.embeds.map((e, i) => (i ? e : { ...e, thumbnail: { url: imagem } })) };
        r = await this.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(comFoto) });
      } else if (imagem) {
        const form = new FormData();
        const comFoto = { ...corpo, embeds: corpo.embeds.map((e, i) => (i ? e : { ...e, thumbnail: { url: 'attachment://aviso.png' } })) };
        form.append('payload_json', JSON.stringify(comFoto));
        form.append('files[0]', new Blob([imagem], { type: 'image/png' }), 'aviso.png');
        r = await this.fetch(url, { method: 'POST', body: form });
      } else {
        r = await this.fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(corpo) });
      }
      this.ultimoEnvio = this.agora();
      if (r.status === 429) {
        const espera = Math.min(60_000, Math.max(1_000, Number(r.headers?.get?.('retry-after')) * 1000 || 5_000));
        this.pausaAte = this.agora() + espera;
        return { ok: false, status: 429, repetir: true };
      }
      if (r.status === 401 || r.status === 404) return { ok: false, status: r.status, erro: 'O Discord não achou esse webhook (apagado ou endereço errado).' };
      return { ok: r.ok, status: r.status };
    } catch (e) {
      return { ok: false, erro: e.message };
    }
  }

  async rodar() {
    if (this.rodando) return;
    this.rodando = true;
    try {
      while (this.fila.length) {
        const espera = Math.max(this.pausaAte - this.agora(), this.ultimoEnvio + INTERVALO_MS - this.agora(), 0);
        if (espera > 0) await this.esperar(espera);
        const item = this.fila[0];
        const r = await this.postar(item.url, item.corpo, item.imagem);
        if (r.repetir) continue;
        this.fila.shift();
        if (!r.ok) this.log(`Discord: aviso não enviado (${r.erro ?? `status ${r.status}`})`);
      }
    } finally {
      this.rodando = false;
    }
  }
}
