'use strict';

/**
 * O endereço de reserva dos arquivos públicos: http://<IP da VPS>/api/uploads/…
 *
 * A Meta baixa fotos, capas (e o vídeo, quando não vai direto) pela URL
 * pública: https://DOMINIO/api/uploads/…. Quando ela não alcança o domínio —
 * um registro AAAA (IPv6) no DNS que não é desta VPS, certificado, rota —, o
 * container volta ERROR sem motivo. O Caddy também serve /api/uploads pelo IP,
 * em HTTP (frontend/Caddyfile, "Plano B da Meta"), e a publicação tenta por lá.
 *
 * O IP sai do registro A do domínio (o mesmo que a Meta usaria em IPv4).
 * IP_PUBLICO no .env fixa outro, se precisar.
 */

const dnsPadrao = require('dns').promises;
const net = require('net');

const CACHE_MS = 10 * 60 * 1000;
const cache = new Map(); // host → { ip, em }

/* Os testes trocam o resolvedor. */
const deps = { resolve4: host => dnsPadrao.resolve4(host), agora: () => Date.now() };

async function ipv4De(host) {
  if (process.env.IP_PUBLICO && net.isIPv4(process.env.IP_PUBLICO.trim())) return process.env.IP_PUBLICO.trim();
  const guardado = cache.get(host);
  if (guardado && deps.agora() - guardado.em < CACHE_MS) return guardado.ip;
  let ip = null;
  try {
    // Nunca segura uma publicação: DNS sem resposta em 5 s = sem reserva.
    const lista = await Promise.race([deps.resolve4(host), new Promise((_, nao) => setTimeout(() => nao(new Error('DNS lento')), 5000).unref())]);
    ip = lista.find(a => net.isIPv4(a)) || null;
  } catch { /* sem registro A: sem reserva */ }
  cache.set(host, { ip, em: deps.agora() });
  return ip;
}

/**
 * https://DOMINIO/api/uploads/x.jpg → http://IP/api/uploads/x.jpg.
 * null quando não há reserva (URL de fora, já pelo IP, sem registro A).
 */
async function reservaDe(url) {
  if (!url) return null;
  let u;
  try { u = new URL(String(url)); } catch { return null; }
  if (!u.pathname.startsWith('/api/uploads/')) return null;
  if (net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) return null;
  const ip = await ipv4De(u.hostname);
  return ip ? `http://${ip}${u.pathname}${u.search}` : null;
}

module.exports = { reservaDe, ipv4De, _deps: deps, _cache: cache };
