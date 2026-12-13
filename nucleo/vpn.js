// Lembrete de VPN: os Termos do PokeIdle não deixam jogar por VPN, VPS nem proxy, e o jogo bloqueia a conexão.
// O hub só AVISA: nunca liga, desliga nem mexe na VPN. Sem Electron, para dar para testar.
//
// Como ele desconfia, sem perguntar nada a site nenhum (nada sai do seu PC):
//  1. os adaptadores de rede ligados (no Windows, a descrição de cada um: "WireGuard Tunnel", "TAP-Windows",
//     "NordLynx", "Wintun"...);
//  2. por qual adaptador sai a internet (a rota padrão de menor custo);
//  3. se o Windows/Chromium manda as conexões do jogo por um proxy.
// Redes "de casa" virtuais (Tailscale, ZeroTier, Hamachi) só contam se a internet sair por elas; Hyper-V, WSL,
// VirtualBox e VMware não contam. VPN ligada no roteador não aparece no PC: essa o hub não vê.

const VPN = /wireguard|wintun|tap-windows|\btap\d|openvpn|nordlynx|nordvpn|proton ?vpn|mullvad|expressvpn|express ?vpn|surfshark|cyberghost|windscribe|private internet access|\bpia\b|hotspot ?shield|tunnelbear|cloudflare ?warp|\bwarp\b|forticlient|fortinet|anyconnect|cisco.*vpn|globalprotect|pangp|zscaler|softether|\bpptp\b|\bl2tp\b|ikev2|\bsstp\b|\bvpn\b|^tun\d|^wg\d|^ppp\d|^utun\d/i;
const MALHA = /tailscale|zerotier|hamachi|radmin/i; // redes virtuais "de casa": só contam com a internet passando por elas
const IGNORAR = /hyper-v|vethernet|wsl|virtualbox|vmware|vmnet|loopback|bluetooth|docker|npcap|kvm|virbr|^lo$/i;

/**
 * adaptadores: [{ nome, descricao, ligado, rotaPadrao, metrica }]  (rotaPadrao: a internet sai por ele)
 * proxy: o que o Chromium usaria para o jogo ('DIRECT' quando não há proxy)
 * Devolve { vpn: bool, motivos: [texto], nomes: [nome] } — `vpn` só quando a internet passa por VPN ou proxy,
 * ou quando um app de VPN comercial está conectado (pode estar no modo de túnel dividido).
 */
export function avaliarVpn({ adaptadores = [], proxy = 'DIRECT' } = {}) {
  const motivos = [];
  const nomes = [];
  const ligados = (Array.isArray(adaptadores) ? adaptadores : []).filter((a) => a && a.ligado !== false);
  const texto = (a) => `${a.nome ?? ''} ${a.descricao ?? ''}`.trim();
  const rotas = ligados.filter((a) => a.rotaPadrao);
  const menor = rotas.length ? Math.min(...rotas.map((a) => Number(a.metrica) || 0)) : null;
  for (const a of ligados) {
    const t = texto(a);
    if (!t || IGNORAR.test(t)) continue;
    const malha = MALHA.test(t);
    const vpn = VPN.test(t) || VPN.test(a.nome ?? '');
    if (!malha && !vpn) continue;
    const internet = a.rotaPadrao && (Number(a.metrica) || 0) === menor;
    if (malha && !internet) continue;
    nomes.push(a.nome || a.descricao);
    motivos.push(internet ? `a internet está saindo por ${a.nome || a.descricao}` : `${a.nome || a.descricao} está conectada`);
  }
  const p = String(proxy ?? 'DIRECT').trim();
  if (p && !/^DIRECT$/i.test(p)) {
    nomes.push('proxy');
    motivos.push(`as conexões do jogo passam por um proxy (${p.replace(/^(PROXY|HTTPS|SOCKS5?|SOCKS4)\s+/i, '').split(';')[0]})`);
  }
  return { vpn: motivos.length > 0, motivos, nomes };
}

/** Adaptadores do Windows a partir do JSON do PowerShell (Get-NetAdapter + rotas padrão). */
export function adaptadoresDoWindows(json) {
  let d;
  try { d = typeof json === 'string' ? JSON.parse(json) : json; } catch { return []; }
  const lista = (v) => (Array.isArray(v) ? v : v ? [v] : []);
  const rotas = new Map();
  for (const r of lista(d?.rotas)) {
    const i = Number(r.ifIndex);
    const m = (Number(r.RouteMetric) || 0) + (Number(r.InterfaceMetric) || 0);
    if (Number.isFinite(i) && (!rotas.has(i) || m < rotas.get(i))) rotas.set(i, m);
  }
  return lista(d?.adaptadores).map((a) => ({
    nome: String(a.Name ?? ''), descricao: String(a.InterfaceDescription ?? ''),
    ligado: String(a.Status ?? 'Up') === 'Up',
    rotaPadrao: rotas.has(Number(a.ifIndex)), metrica: rotas.get(Number(a.ifIndex)) ?? null,
  }));
}

// O PowerShell que lê os adaptadores ligados e as rotas padrão (só leitura).
export const COMANDO_WINDOWS = "$a = @(Get-NetAdapter -ErrorAction SilentlyContinue | Where-Object Status -eq 'Up' | Select-Object Name,InterfaceDescription,ifIndex,Status); "
  + "$r = @(Get-NetRoute -DestinationPrefix '0.0.0.0/0' -ErrorAction SilentlyContinue | Select-Object ifIndex,RouteMetric,InterfaceMetric); "
  + "@{ adaptadores = $a; rotas = $r } | ConvertTo-Json -Depth 3 -Compress";

/** Linux: /proc/net/route diz por qual interface sai a internet; os nomes vêm do os.networkInterfaces(). */
export function adaptadoresDoLinux(interfaces, procNetRoute = '') {
  const padrao = new Map();
  for (const linha of String(procNetRoute).split('\n').slice(1)) {
    const c = linha.trim().split(/\s+/);
    if (c.length > 6 && c[1] === '00000000' && c[7] === '00000000') {
      const m = Number(c[6]) || 0;
      if (!padrao.has(c[0]) || m < padrao.get(c[0])) padrao.set(c[0], m);
    }
  }
  return Object.entries(interfaces ?? {}).filter(([, ends]) => (ends ?? []).some((e) => !e.internal))
    .map(([nome]) => ({ nome, descricao: '', ligado: true, rotaPadrao: padrao.has(nome), metrica: padrao.get(nome) ?? null }));
}

/** Texto do aviso. */
export function textoDoAvisoVpn(r) {
  const nomes = [...new Set(r?.nomes ?? [])];
  return {
    titulo: nomes.includes('proxy') && nomes.length === 1 ? 'Proxy ligado: desligue para jogar' : 'VPN ligada? Desligue para jogar',
    texto: `${(r?.motivos ?? []).join('; ')}. O PokeIdle não deixa jogar por VPN, VPS nem proxy e bloqueia a conexão. Desligue e as contas voltam sozinhas.`,
  };
}
