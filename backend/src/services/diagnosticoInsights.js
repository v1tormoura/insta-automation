'use strict';

/**
 * Diagnóstico dos números do Instagram — conta por conta, NA HORA.
 *
 * Para cada conta conectada do usuário, lado a lado:
 *   - o que a Meta responde agora (lista de stories e as métricas de cada um;
 *     as métricas do post que mais ganhou hoje);
 *   - o que o painel tem guardado (o número do post, os números do dia em
 *     `insights_do_dia`, a foto de seguidores de antes de hoje);
 *   - o que o painel calculou com isso (ganho de hoje, views nos stories).
 *
 * E os envios: a fila, os envios ativos, os últimos posts com o erro exato
 * e, por conta, se ela pode publicar agora e a cota da Meta.
 *
 * Existe para achar a causa de um número errado ou de um envio parado sem
 * acesso ao servidor: a tela mostra o relatório e um botão de copiar.
 *
 * testeDaMeta: o teste REAL de download — cria um container de foto (sem
 * publicar) apontando para uma imagem deste servidor, pelo domínio e pelo IP
 * da VPS, e diz se a Meta conseguiu baixar cada uma.
 */

const { sql } = require('../db');
const { accounts } = require('../repos');
const graph = require('./instagramAPI');
const ganhos = require('./ganhosDiarios');
const { etiqueta, inicioDoDia } = require('./periodoDeMetricas');
const { emParalelo } = require('../utils/emParalelo');
const { reservaDe } = require('./enderecoReserva');

const FUSO = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
const RUINS = ['banida', 'token_invalido'];

const erroCurto = e => [e?.code, e?.subcode].filter(Boolean).join('/') + (e?.code ? ' ' : '') + String(e?.message || e).slice(0, 160);

/** As métricas como a Meta devolveu, nome → valor (ou o objeto inteiro, se vier diferente). */
function metricas(resposta) {
  const m = {};
  for (const item of resposta?.data || []) {
    m[item.name] = item.total_value?.value ?? item.values?.[item.values.length - 1]?.value ?? item.value ?? null;
  }
  return m;
}

async function pedir(caminho, params, token) {
  try {
    return { ok: true, dados: await graph.get(caminho, params, token) };
  } catch (e) {
    return { ok: false, erro: erroCurto(e) };
  }
}

/** Tenta as listas em ordem; devolve a primeira que a Meta aceitar e o erro de cada uma que recusou. */
async function metricasDe(id, listas, token) {
  const recusas = [];
  for (const metric of listas) {
    const r = await pedir(`/${id}/insights`, { metric }, token);
    if (r.ok) return { pedido: metric, meta: metricas(r.dados), recusas };
    recusas.push(`${metric}: ${r.erro}`);
  }
  return { pedido: null, meta: null, recusas };
}

async function daConta(conta, usuarioId, inicio, hoje) {
  const r = {
    id: conta.id, username: conta.username, saude: conta.healthStatus, conectada: !RUINS.includes(conta.healthStatus) && !!conta.accessToken && !!conta.igUserId,
    seguidores: { agora: Number(conta.followers) || 0, base: null, ultimaLeituraPerfil: conta.lastSync || null },
  };
  const [base] = await sql`
    select dia, seguidores from seguidores_do_dia where account_id = ${conta.id} and dia < ${hoje} order by dia desc limit 1`;
  if (base) r.seguidores.base = { dia: base.dia, seguidores: base.seguidores, ganho: r.seguidores.agora - base.seguidores };
  if (!r.conectada) return r;
  const token = conta.accessToken;

  /* Posts: o que foi lido hoje e o que o painel calculou. */
  const linhas = await ganhos.ganhosDesde({ usuarioId, inicio, contaIds: [conta.id] });
  const posts = linhas.filter(l => l.mediaType !== 'STORY');
  const storiesCalc = linhas.filter(l => l.mediaType === 'STORY');
  const [leitura] = await sql`
    select count(*)::int as total, count(*) filter (where synced_at >= ${inicio})::int as lidos_hoje, max(synced_at) as ultima
    from insights where account_id = ${conta.id} and media_type <> 'STORY'`;
  r.posts = {
    noBanco: leitura?.total || 0, lidosHoje: leitura?.lidosHoje || 0, ultimaLeitura: leitura?.ultima || null,
    viewsGanhasHoje: Math.round(posts.reduce((t, l) => t + Number(l.ganhoViews || 0), 0)),
  };

  const melhor = [...posts].sort((a, b) => b.ganhoViews - a.ganhoViews)[0];
  if (melhor) {
    const [salvo] = await sql`
      select media_type, posted_at, video_views, impressions, reach, synced_at from insights where ig_media_id = ${melhor.igMediaId}`;
    const dias = await sql`
      select dia, views, primeiras_views, reach from insights_do_dia
      where account_id = ${conta.id} and ig_media_id = ${melhor.igMediaId} order by dia desc limit 6`;
    const agoraNaMeta = await metricasDe(melhor.igMediaId, ['views,reach', 'reach'], token);
    r.melhorPost = {
      igMediaId: melhor.igMediaId, permalink: melhor.permalink || '', publicadoEm: salvo?.postedAt || melhor.postedAt || null,
      publicadoHoje: !!(salvo?.postedAt && new Date(salvo.postedAt) >= inicio),
      salvo: salvo ? { tipo: salvo.mediaType, views: salvo.videoViews, impressions: salvo.impressions, alcance: salvo.reach, lidoEm: salvo.syncedAt } : null,
      viewsUsadas: Math.round(melhor.views), ganhoCalculado: Math.round(melhor.ganhoViews),
      numerosDoDia: dias.map(d => ({ dia: d.dia, views: d.views, primeirasDoDia: d.primeirasViews, alcance: d.reach })),
      metaAgora: agoraNaMeta,
    };
  }

  /* Stories: o que a Meta lista agora e o que foi guardado. */
  const lista = await pedir(`/${conta.igUserId}/stories`, { fields: 'id,media_type,timestamp,permalink' }, token);
  if (!lista.ok) {
    r.stories = { erroNaLista: lista.erro };
  } else {
    const itens = (lista.dados?.data || []).slice(0, 8);
    const detalhes = [];
    await emParalelo(itens, 4, async s => {
      const m = await metricasDe(s.id, ['views,reach', 'impressions,reach', 'reach'], token);
      const [salvo] = await sql`select impressions, reach, synced_at from insights where ig_media_id = ${String(s.id)}`;
      detalhes.push({ id: s.id, publicadoEm: s.timestamp || null, metaAgora: m, salvo: salvo ? { views: salvo.impressions, alcance: salvo.reach, lidoEm: salvo.syncedAt } : null });
    });
    r.stories = {
      noArAgora: (lista.dados?.data || []).length,
      viewsCalculadasHoje: Math.round(storiesCalc.reduce((t, l) => t + Number(l.ganhoViews || 0), 0)),
      lidosHoje: storiesCalc.length,
      itens: detalhes,
    };
  }
  return r;
}

/* ── O domínio público: de onde a Meta baixa fotos e capas ─────────────── */

async function dominio() {
  const config = require('../config');
  const base = config.publicUrl || '';
  let host = '';
  try { host = new URL(base).hostname; } catch { return { publicUrl: base, erro: 'PUBLIC_URL inválida' }; }
  const dns = require('dns').promises;
  const [ipv4, ipv6] = await Promise.all([dns.resolve4(host).catch(() => []), dns.resolve6(host).catch(() => [])]);
  const teste = await new Promise(resolve => {
    const https = base.startsWith('https') ? require('https') : require('http');
    const req = https.get(`${base}/healthz`, { family: 4, timeout: 10_000 }, r => { resolve({ ok: r.statusCode === 200, status: r.statusCode }); r.resume(); });
    req.on('timeout', () => { req.destroy(); resolve({ ok: false, erro: 'sem resposta em 10 s' }); });
    req.on('error', e => resolve({ ok: false, erro: e.message }));
  });
  return { publicUrl: base, host, ipv4, ipv6, respondePeloEnderecoPublico: teste };
}

/* ── Teste real: a Meta baixa uma foto deste servidor? ─────────────────── */

const ARQUIVO_TESTE = 'diagnostico/teste-meta.jpg';
const espera = { ms: 3000, limiteMs: 40_000 }; // os testes encurtam

async function esperarContainer(id, token) {
  const inicio = Date.now();
  let ultimo = null;
  for (;;) {
    const r = await pedir(`/${id}`, { fields: 'status_code,status' }, token);
    if (!r.ok) return { estado: 'sem resposta', erro: r.erro };
    ultimo = r.dados || {};
    if (['FINISHED', 'ERROR', 'EXPIRED'].includes(ultimo.status_code) || Date.now() - inicio >= espera.limiteMs) break;
    await new Promise(ok => setTimeout(ok, espera.ms));
  }
  return { estado: ultimo?.status_code || 'sem resposta', status: ultimo?.status || null };
}

/** Container de foto (nunca publicado) com image_url = url; espera a Meta baixar. */
async function testarUrl(conta, url) {
  const inicio = Date.now();
  let criado;
  try {
    criado = await graph.post(`/${conta.igUserId}/media`, { image_url: url }, conta.accessToken);
  } catch (e) {
    return { url, estado: 'recusado', erro: erroCurto(e), daConta: !!require('./contas').classificarErro(e) };
  }
  if (!criado?.id) return { url, estado: 'recusado', erro: 'a Meta não devolveu o container' };
  return { url, container: String(criado.id), ...(await esperarContainer(String(criado.id), conta.accessToken)), segundos: Math.round((Date.now() - inicio) / 1000) };
}

/** O próprio servidor consegue baixar a URL? (separa "a Meta não alcança" de "nem daqui"). */
async function baixaDaqui(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) });
    const bytes = (await r.arrayBuffer()).byteLength;
    return { ok: r.ok && bytes > 0, status: r.status, bytes };
  } catch (e) {
    return { ok: false, erro: String(e?.cause?.code || e?.message || e).slice(0, 120) };
  }
}

async function testeDaMeta(usuarioId) {
  const contas = (await accounts.de(usuarioId).findMany())
    .filter(c => c.accessToken && c.igUserId && !RUINS.includes(c.healthStatus));
  if (!contas.length) return { erro: 'Nenhuma conta conectada para testar.' };

  const fs = require('fs');
  const path = require('path');
  const destino = path.resolve(__dirname, '../../uploads', ARQUIVO_TESTE);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.copyFileSync(path.resolve(__dirname, '../assets/teste-meta.jpg'), destino);

  const { urlPublica } = require('./publicar');
  const pelaUrl = `${urlPublica(ARQUIVO_TESTE)}?t=${Date.now()}`;
  const peloIp = await reservaDe(pelaUrl);
  const [daquiDominio, daquiIp] = await Promise.all([baixaDaqui(pelaUrl), peloIp ? baixaDaqui(peloIp) : null]);

  let resultado = null;
  for (const conta of contas.slice(0, 3)) {
    const [dominio, ip] = await Promise.all([testarUrl(conta, pelaUrl), peloIp ? testarUrl(conta, peloIp) : null]);
    resultado = { conta: conta.username, dominio: { ...dominio, servidorBaixa: daquiDominio }, ip: ip ? { ...ip, servidorBaixa: daquiIp } : null };
    // Conta com problema (token, permissão): tenta com a próxima.
    if (!(dominio.estado === 'recusado' && dominio.daConta)) break;
  }
  return { ...resultado, feitoEm: new Date().toISOString() };
}

/* ── Envios: por que algo não publicou ─────────────────────────────────── */

async function envios(usuarioId, contas) {
  const [fila, ativos, ultimos] = await Promise.all([
    sql`select name, status, count(*)::int as n, min(run_at) as mais_antigo, min(locked_at) as rodando_desde
        from queue_jobs group by name, status order by name, status`,
    sql`select id, name, type, status, current_round, total_rounds, rounds_completed, posts_published, posts_errors,
          interval_minutes, intervalo_entre_contas, simultaneous_limit, next_round_at, last_error, created_at, updated_at,
          cardinality(account_ids) as contas, cardinality(media_files) as midias
        from jobs where usuario_id = ${usuarioId} and status not in ('completed', 'cancelled')
        order by created_at desc limit 15`,
    sql`select p.created_at, p.updated_at, p.status, p.error, p.media_type, p.post_type, p.job_name,
          cardinality(p.account_ids) as contas, jsonb_array_length(coalesce(p.midias_publicadas, '[]'::jsonb)) as publicadas
        from posts p where p.usuario_id = ${usuarioId} order by p.created_at desc limit 20`,
  ]);
  const { podePublicarAgora } = require('../worker');
  const porConta = [];
  await emParalelo(contas.filter(c => c.accessToken && c.igUserId), 4, async c => {
    let ritmo = null;
    try { ritmo = await podePublicarAgora(c); } catch (e) { ritmo = { erro: erroCurto(e) }; }
    const cota = await pedir(`/${c.igUserId}/content_publishing_limit`, { fields: 'quota_usage,config' }, c.accessToken);
    porConta.push({
      username: c.username, saude: c.healthStatus, ultimoErro: c.lastError || '', postsHoje: c.postsToday, ultimoPost: c.lastPostDate || null,
      podePublicar: ritmo, cotaNaMeta: cota.ok ? (Array.isArray(cota.dados?.data) ? cota.dados.data[0] : cota.dados) : { erro: cota.erro },
    });
  });
  porConta.sort((a, b) => String(a.username).localeCompare(String(b.username)));
  return { fila, ativos, ultimos, porConta };
}

async function gerar(usuarioId) {
  const agora = new Date();
  const hoje = etiqueta(agora);
  const inicio = inicioDoDia(hoje);
  const contas = await accounts.de(usuarioId).findMany();
  const saida = [];
  await emParalelo(contas, 4, async conta => {
    try {
      saida.push(await daConta(conta, usuarioId, inicio, hoje));
    } catch (e) {
      saida.push({ id: conta.id, username: conta.username, erro: erroCurto(e) });
    }
  });
  saida.sort((a, b) => String(a.username).localeCompare(String(b.username)));
  const [medicao] = await sql`select min(dia) as desde, count(*)::int as linhas from insights_do_dia where usuario_id = ${usuarioId}`;
  let envio;
  try { envio = await envios(usuarioId, contas); } catch (e) { envio = { erro: erroCurto(e) }; }
  try { envio.dominio = await dominio(); } catch (e) { envio.dominio = { erro: erroCurto(e) }; }
  envio.envioDiretoDeVideo = process.env.PUBLICAR_POR_URL !== '1';
  return {
    geradoEm: agora.toISOString(), fuso: FUSO, hoje, inicioDoDia: inicio.toISOString(),
    // A versão no ar (deploy.sh): confirma se a última atualização já entrou.
    servidor: {
      versao: process.env.VERSAO || null, versaoEm: process.env.VERSAO_EM || null,
      noArDesde: new Date(Date.now() - process.uptime() * 1000).toISOString(),
    },
    medicaoDiaria: { desde: medicao?.desde || null, linhas: medicao?.linhas || 0 },
    contas: saida,
    envios: envio,
  };
}

module.exports = { gerar, metricas, testeDaMeta, _espera: espera };
