import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adaptadoresDoLinux, adaptadoresDoWindows, avaliarVpn, textoDoAvisoVpn } from '../nucleo/vpn.js';

const wifi = { nome: 'Wi-Fi', descricao: 'Intel(R) Wi-Fi 6 AX201', ligado: true, rotaPadrao: true, metrica: 35 };

test('VPN: sem VPN nem proxy, nada a avisar', () => {
  assert.deepEqual(avaliarVpn({ adaptadores: [wifi, { nome: 'vEthernet (WSL)', descricao: 'Hyper-V Virtual Ethernet Adapter', ligado: true }], proxy: 'DIRECT' }), { vpn: false, motivos: [], nomes: [] });
});

test('VPN: a internet saindo pela VPN (NordLynx, WireGuard, TAP)', () => {
  for (const d of ['NordLynx Tunnel', 'WireGuard Tunnel', 'TAP-Windows Adapter V9', 'Wintun Userspace Tunnel', 'ProtonVPN TUN']) {
    const r = avaliarVpn({ adaptadores: [wifi, { nome: 'Túnel', descricao: d, ligado: true, rotaPadrao: true, metrica: 5 }] });
    assert.equal(r.vpn, true, d);
    assert.match(r.motivos[0], /internet está saindo por Túnel/);
  }
});

test('VPN comercial conectada mesmo sem a rota padrão (túnel dividido) também avisa', () => {
  const r = avaliarVpn({ adaptadores: [wifi, { nome: 'Mullvad', descricao: 'Mullvad Tunnel', ligado: true, rotaPadrao: false }] });
  assert.equal(r.vpn, true);
  assert.match(r.motivos[0], /Mullvad está conectada/);
});

test('Tailscale e ZeroTier só contam se a internet passar por eles; VPN desligada não conta', () => {
  assert.equal(avaliarVpn({ adaptadores: [wifi, { nome: 'Tailscale', descricao: 'Tailscale Tunnel', ligado: true, rotaPadrao: false }] }).vpn, false);
  assert.equal(avaliarVpn({ adaptadores: [wifi, { nome: 'Tailscale', descricao: 'Tailscale Tunnel', ligado: true, rotaPadrao: true, metrica: 1 }] }).vpn, true);
  assert.equal(avaliarVpn({ adaptadores: [wifi, { nome: 'NordLynx', descricao: 'NordLynx Tunnel', ligado: false }] }).vpn, false);
});

test('Proxy: o Chromium mandaria o jogo por um proxy', () => {
  const r = avaliarVpn({ adaptadores: [wifi], proxy: 'PROXY 10.0.0.1:8080' });
  assert.equal(r.vpn, true);
  assert.deepEqual(r.nomes, ['proxy']);
  assert.match(textoDoAvisoVpn(r).titulo, /Proxy ligado/);
  assert.match(textoDoAvisoVpn(avaliarVpn({ adaptadores: [{ nome: 'wg0', ligado: true, rotaPadrao: true, metrica: 0 }] })).texto, /não deixa jogar por VPN, VPS nem proxy/);
});

test('Windows: lê o JSON do PowerShell (um adaptador ou vários, rotas com a métrica somada)', () => {
  const json = JSON.stringify({
    adaptadores: [{ Name: 'Wi-Fi', InterfaceDescription: 'Intel Wi-Fi', ifIndex: 12, Status: 'Up' }, { Name: 'NordLynx', InterfaceDescription: 'NordLynx Tunnel', ifIndex: 30, Status: 'Up' }],
    rotas: [{ ifIndex: 12, RouteMetric: 0, InterfaceMetric: 35 }, { ifIndex: 30, RouteMetric: 0, InterfaceMetric: 5 }],
  });
  const a = adaptadoresDoWindows(json);
  assert.deepEqual(a.map((x) => [x.nome, x.rotaPadrao, x.metrica]), [['Wi-Fi', true, 35], ['NordLynx', true, 5]]);
  assert.equal(avaliarVpn({ adaptadores: a }).vpn, true);
  // Um adaptador só vem como objeto, não lista.
  assert.equal(adaptadoresDoWindows(JSON.stringify({ adaptadores: { Name: 'Wi-Fi', InterfaceDescription: 'x', ifIndex: 1, Status: 'Up' }, rotas: null })).length, 1);
  assert.deepEqual(adaptadoresDoWindows('lixo'), []);
});

test('Linux: a interface da rota padrão vem do /proc/net/route', () => {
  const rotas = 'Iface\tDestination\tGateway\tFlags\tRefCnt\tUse\tMetric\tMask\nwlan0\t00000000\t0101A8C0\t0003\t0\t0\t600\t00000000\nwg0\t00000000\t00000000\t0001\t0\t0\t50\t00000000\n';
  const a = adaptadoresDoLinux({ lo: [{ internal: true }], wlan0: [{ internal: false }], wg0: [{ internal: false }] }, rotas);
  assert.deepEqual(a.map((x) => [x.nome, x.metrica]), [['wlan0', 600], ['wg0', 50]]);
  assert.equal(avaliarVpn({ adaptadores: a }).vpn, true);
});
