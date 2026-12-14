// Endereços das lives e o script que lê o saldo e o baú no chat (o mesmo do Android, LivesNativas.java).
export function urlPlayer(plataforma, canal, qualidade = '', { mudo = true } = {}) {
  const c = encodeURIComponent(canal);
  const m = mudo ? 'true' : 'false';
  if (plataforma === 'twitch') return `https://player.twitch.tv/?channel=${c}&parent=twitch.tv&muted=${m}&autoplay=true${qualidade ? `&quality=${encodeURIComponent(qualidade)}` : ''}`;
  return `https://player.kick.com/${c}?muted=${m}&autoplay=true`;
}

export const urlChat = (plataforma, canal) => (plataforma === 'twitch'
  ? `https://www.twitch.tv/popout/${encodeURIComponent(canal)}/chat?popout=`
  : `https://kick.com/popout/${encodeURIComponent(canal)}/chat`);

// O baú (bônus de assistir da Twitch) é clicado só se `pegarBau`; resgatar recompensas nunca acontece aqui.
export const scriptDeLeitura = (plataforma, pegarBau) => `(() => {
  const r = { saldo: null, bau: false, logado: false };
  const num = (t) => { const m = String(t || '').match(/\\d[\\d.,]*\\s*(mil|k|m)?/i); return m ? m[0] : null; };
  if (${JSON.stringify(plataforma === 'twitch' ? 'twitch' : 'kick')} === 'twitch') {
    const s = [...document.querySelectorAll('[data-test-selector="community-points-summary"] [data-test-selector*="balance"]')];
    if (s.length) r.saldo = num(s[s.length - 1].textContent);
    r.logado = !!document.querySelector('[data-a-target="chat-input"]') && !document.querySelector('[data-a-target="login-button"]');
    const b = document.querySelector('.claimable-bonus__icon');
    if (b && ${pegarBau ? 'true' : 'false'}) { (b.closest('button') || b).click(); r.bau = true; }
    return r;
  }
  r.logado = !!document.querySelector('[data-testid="chat-input"], [contenteditable="true"], textarea');
  const rod = [...document.querySelectorAll('button')].filter((x) => { const q = x.getBoundingClientRect(); return q.top > innerHeight - 70 && q.width > 0; })
    .sort((x, y) => x.getBoundingClientRect().left - y.getBoundingClientRect().left);
  const p = rod.find((x) => /point|ponto/i.test((x.getAttribute('aria-label') || '') + (x.getAttribute('data-testid') || '')))
    || rod.find((x) => /^\\s*\\d[\\d.,]*\\s*(mil|k|m)?\\s*$/i.test(x.textContent));
  if (p) r.saldo = num(p.textContent);
  return r;
})()`;
