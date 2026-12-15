// Avisos no Telegram por um bot seu: você cria o bot com o @BotFather (/newbot), cola o token no hub, manda
// qualquer mensagem para o bot e aperta "Descobrir o chat": o hub lê de quem veio a mensagem e guarda o chat.
// O token é uma senha (quem tem, manda mensagens como o bot): fica no cofre, cifrado, e nunca aparece na tela
// nem no registro. Sem Electron: o envio recebe o `fetch` de fora. Vão os mesmos avisos marcados para o
// Discord (a coluna "Celular" das Preferências), com o título, o texto e, quando houver, a imagem.

export const API = 'https://api.telegram.org';
export const INTERVALO_MS = 1_100; // o Telegram aceita ~1 mensagem por segundo no mesmo chat
export const FILA_MAX = 30;

/** Token do @BotFather: números, dois-pontos e 30 a 50 letras/números. */
export const tokenValido = (t) => /^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(String(t ?? '').trim());
/** Chat: o número do chat (pode ter o sinal de menos dos grupos). */
export const chatValido = (c) => /^-?\d{3,20}$/.test(String(c ?? '').trim());

// Nenhuma mensagem de erro sai com o token (o endereço da API leva o token).
const semToken = (m) => String(m ?? '').replace(/\d{5,15}:[A-Za-z0-9_-]{30,60}/g, '[token]');

/** Só o fim do número do bot, para mostrar que há um token salvo sem mostrar o token. */
export function mascararToken(t) {
  if (!tokenValido(t)) return null;
  const id = String(t).split(':')[0];
  return `bot …${id.slice(-4)}`;
}

// Texto simples (sem formatação: nada no aviso vira link ou comando).
export function textoDoAviso(aviso) {
  const titulo = String(aviso.titulo ?? '').slice(0, 240);
  const texto = String(aviso.texto ?? '').slice(0, 3000);
  return texto ? `${titulo}\n${texto}` : titulo;
}

/** O chat da mensagem mais nova que chegou para o bot (uma conversa privada com ele). */
export function chatDasAtualizacoes(r) {
  const lista = Array.isArray(r?.result) ? r.result : [];
  for (let i = lista.length - 1; i >= 0; i--) {
    const m = lista[i]?.message ?? lista[i]?.edited_message ?? lista[i]?.channel_post;
    const id = m?.chat?.id;
    if (id != null && chatValido(String(id))) return { id: String(id), nome: m.chat.first_name ?? m.chat.title ?? m.chat.username ?? null };
  }
  return null;
}

/** Fila com intervalo mínimo entre envios. `fetch(url, opts)` e `log(texto)` vêm de fora. */
export class EnvioTelegram {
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

  /** Põe na fila; `imagem` (Buffer de um PNG) é opcional. Devolve false se token/chat inválidos ou fila cheia. */
  enviar(token, chat, aviso, imagem = null) {
    if (!tokenValido(token) || !chatValido(chat) || this.fila.length >= FILA_MAX) return false;
    this.fila.push({ token, chat, texto: textoDoAviso(aviso), imagem });
    this.rodar();
    return true;
  }

  async testar(token, chat) {
    if (!tokenValido(token)) return { ok: false, erro: 'Token inválido: copie o token que o @BotFather mandou.' };
    if (!chatValido(chat)) return { ok: false, erro: 'Falta o chat: mande uma mensagem para o seu bot e aperte "Descobrir o chat".' };
    return this.postar({ token, chat, texto: 'Teste do PokeHubIdle\nOs avisos do hub vão chegar aqui.' });
  }

  /** Lê as mensagens que chegaram para o bot e devolve o chat da mais nova. */
  async descobrirChat(token) {
    if (!tokenValido(token)) return { ok: false, erro: 'Salve o token do bot primeiro.' };
    try {
      const r = await this.fetch(`${API}/bot${token}/getUpdates?limit=20&allowed_updates=%5B%22message%22%5D`, { method: 'GET' });
      if (r.status === 401 || r.status === 404) return { ok: false, erro: 'O Telegram não aceitou o token (bot apagado ou token errado).' };
      const chat = chatDasAtualizacoes(await r.json());
      return chat ? { ok: true, chat } : { ok: false, erro: 'Nenhuma mensagem nova para o bot: abra o seu bot no Telegram, mande "oi" e tente de novo.' };
    } catch (e) {
      return { ok: false, erro: semToken(e.message) };
    }
  }

  async postar({ token, chat, texto, imagem = null }) {
    try {
      let r;
      if (typeof imagem === 'string' && /^https:\/\//.test(imagem)) {
        // Imagem por endereço público (o sprite do PokeAPI): o próprio Telegram busca; nada é baixado aqui.
        r = await this.fetch(`${API}/bot${token}/sendPhoto`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: String(chat), photo: imagem, caption: texto.slice(0, 1000) }) });
      } else if (imagem) {
        const form = new FormData();
        form.append('chat_id', String(chat));
        form.append('caption', texto.slice(0, 1000));
        form.append('photo', new Blob([imagem], { type: 'image/png' }), 'aviso.png');
        r = await this.fetch(`${API}/bot${token}/sendPhoto`, { method: 'POST', body: form });
      } else {
        r = await this.fetch(`${API}/bot${token}/sendMessage`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chat_id: String(chat), text: texto, disable_web_page_preview: true }) });
      }
      this.ultimoEnvio = this.agora();
      if (r.status === 429) {
        let espera = 5;
        try { espera = Number((await r.json())?.parameters?.retry_after) || 5; } catch { /* sem corpo */ }
        this.pausaAte = this.agora() + Math.min(60, Math.max(1, espera)) * 1000;
        return { ok: false, status: 429, repetir: true };
      }
      if (r.status === 401 || r.status === 404) return { ok: false, status: r.status, erro: 'O Telegram não aceitou o token (bot apagado ou token errado).' };
      if (r.status === 400 || r.status === 403) return { ok: false, status: r.status, erro: 'O Telegram recusou o chat: mande uma mensagem para o bot e descubra o chat de novo.' };
      return { ok: r.ok, status: r.status };
    } catch (e) {
      return { ok: false, erro: semToken(e.message) };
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
        const r = await this.postar(item);
        if (r.repetir) continue;
        this.fila.shift();
        // O erro nunca leva o token (o endereço da API tem o token): só o motivo.
        if (!r.ok) this.log(`Telegram: aviso não enviado (${r.erro ?? `status ${r.status}`})`);
      }
    } finally {
      this.rodando = false;
    }
  }
}
