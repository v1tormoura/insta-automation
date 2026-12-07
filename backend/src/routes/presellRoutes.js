'use strict';

/**
 * Presell — páginas de link na bio / pré-venda (porte do Nexora antigo, com extras).
 *
 *   publico  GET /p/:slug             página publicada (conta a visita: origem, aparelho, visitante único)
 *            GET /p/:slug/i/:arquivo  uma imagem da página (à parte, com cache longo)
 *            GET /p/:slug/c/:cardId   clique num botão → conta e redireciona ao destino real
 *   painel   GET    /presell                 lista as páginas (visitas/cliques 7d/30d, mini gráfico)
 *            POST   /presell                 cria
 *            PUT    /presell/:id             salva
 *            DELETE /presell/:id             apaga
 *            POST   /presell/:id/duplicar    cópia (fora do ar)
 *            GET    /presell/:id/estatisticas?dias=7|30|90   série por dia, origens, aparelhos, botões, horários
 *            GET    /presell/:id/qrcode      QR Code do link publicado (PNG)
 *            GET    /presell/endereco?slug=  o endereço está livre?
 *            GET    /presell/modelos         os modelos (com a prévia pronta)
 *            GET    /presell/modelo/:t       a configuração de partida de um modelo
 *            POST   /presell/preview         monta o HTML (prévia ou arquivo para baixar; não salva)
 */

const crypto = require('crypto');
const express = require('express');
const QRCode = require('qrcode');
const { sql, ehUuid } = require('../db');
const config = require('../config');
const presell = require('../services/presell');

const publico = express.Router();
const painel = express.Router();

const FUSO = process.env.TZ || Intl.DateTimeFormat().resolvedOptions().timeZone || 'America/Sao_Paulo';
const SLUG = /^[a-z0-9][a-z0-9-]{1,46}[a-z0-9]$/; // de 3 a 48
const MAX_CONFIG_BYTES = 3 * 1024 * 1024;
const MAX_PAGINAS = 50;
const STATS_VAZIO = () => ({ views7d: 0, clicks7d: 0, views30d: 0, clicks30d: 0, uniques7d: 0, byCard: {}, spark: Array(14).fill(0) });

const baseDaApi = req => config.publicUrl || `${req.protocol}://${req.get('host')}`;
/** Raiz pública do domínio (sem o /api): a página fica em DOMINIO/p/<slug>. */
const raizPublica = req => baseDaApi(req).replace(/\/api$/, '');

/* ── Página publicada: cache das imagens por página ──────────────────────── */

/**
 * As imagens vão embutidas na configuração (data URL). Na página publicada
 * cada uma é servida à parte, pelo começo do sha256 do conteúdo (imagem nova
 * = endereço novo, então o navegador pode guardar para sempre). O cálculo
 * fica guardado por página até ela ser salva de novo.
 */
const cache = new Map();
function preparada(pagina) {
  const marca = new Date(pagina.atualizadoEm).getTime();
  const salva = cache.get(pagina.id);
  if (salva && salva.marca === marca) {
    cache.delete(pagina.id); cache.set(pagina.id, salva); // mais recente no fim
    return salva;
  }
  const cfg = presell.normalizarConfig(pagina.config);
  const chaves = new Map();
  const arquivos = new Map();
  for (const d of presell.imagensDaConfig(cfg)) {
    if (chaves.has(d)) continue;
    const chave = crypto.createHash('sha256').update(d).digest('hex').slice(0, 20);
    const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,(.+)$/.exec(d);
    chaves.set(d, chave);
    if (m) arquivos.set(chave, { tipo: m[1], bytes: Buffer.from(m[2], 'base64') });
  }
  const pronta = { marca, cfg, chaves, arquivos };
  cache.set(pagina.id, pronta);
  while (cache.size > 64) cache.delete(cache.keys().next().value);
  return pronta;
}

async function publicada(slugBruto) {
  const slug = String(slugBruto || '').toLowerCase();
  if (!SLUG.test(slug)) return null;
  const [p] = await sql`select id, usuario_id, config, slug, atualizado_em from presell_pages where slug = ${slug} and publicada = true`.catch(() => []);
  return p || null;
}

/** Quem é o visitante no dia, sem guardar IP: um hash curto que muda todo dia. */
function visitanteDe(req) {
  const dia = new Date().toLocaleDateString('en-CA', { timeZone: FUSO });
  return crypto.createHash('sha256').update([req.ip, req.get('user-agent') || '', dia, config.jwtSecret || 'presell'].join('|')).digest('hex').slice(0, 16);
}

function contar(pagina, tipo, req, extra = {}) {
  const ua = req.get('user-agent') || '';
  if (presell.ehRobo(ua)) return;
  const linha = {
    paginaId: pagina.id, tipo, cardId: extra.cardId || '',
    visitante: visitanteDe(req), dispositivo: presell.dispositivoDe(ua),
    origem: extra.origem || presell.origemDaVisita({ ua, referer: req.get('referer') || '', utm: req.query.utm_source }),
  };
  sql`insert into presell_eventos ${sql(linha)}`.catch(e => console.log(`[Presell] ${tipo}: ${e.message}`));
  // De vez em quando, some com o que já passou de 400 dias (os gráficos vão até 90).
  if (Math.random() < 0.002) sql`delete from presell_eventos where criado_em < now() - interval '400 days'`.catch(() => {});
}

const PAGINA_404 = '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Página não encontrada</title><body style="font-family:system-ui,sans-serif;background:#0b0b12;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;text-align:center;padding:24px"><div><p style="font-size:42px;margin:0">🔗</p><p style="font-weight:700;margin:12px 0 4px">Página não encontrada</p><p style="opacity:.6;margin:0;font-size:14px">O link pode ter saído do ar.</p></div>';

/* ── Público ─────────────────────────────────────────────────────────────── */

publico.get('/p/:slug', async (req, res) => {
  const pagina = await publicada(req.params.slug);
  if (!pagina) return res.status(404).type('html').send(PAGINA_404);
  const { cfg, chaves } = preparada(pagina);
  const ua = req.get('user-agent') || '';
  const origem = presell.origemDaVisita({ ua, referer: req.get('referer') || '', utm: req.query.utm_source });
  const raiz = raizPublica(req);
  const base = `${raiz}/p/${pagina.slug}`;
  const capa = cfg.cover || cfg.avatar;
  const html = presell.construirHtml(cfg, {
    image: d => `${base}/i/${chaves.get(d) || ''}`,
    // O clique leva a origem da visita junto (para saber qual rede converte mais).
    linkDe: k => `${base}/c/${encodeURIComponent(k.id)}?o=${origem}`,
    ogImage: capa ? `${base}/i/${chaves.get(capa)}` : null,
  });
  contar(pagina, 'visita', req, { origem });
  // Montada só a partir da configuração (textos escapados); ainda assim isolada do
  // painel: origem própria (sandbox), sem formulários, sem incorporar em outro site.
  const dono = new URL(raiz).origin;
  res.set({
    'Content-Security-Policy': [
      "default-src 'none'", `img-src ${dono} data:`, "style-src 'unsafe-inline'", "script-src 'unsafe-inline'",
      "base-uri 'none'", "form-action 'none'", "frame-ancestors 'none'",
      'sandbox allow-scripts allow-popups allow-popups-to-escape-sandbox allow-top-navigation-by-user-activation',
    ].join('; '),
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-cache',
  });
  res.type('html').send(html);
});

publico.get('/p/:slug/i/:arquivo', async (req, res) => {
  const pagina = await publicada(req.params.slug);
  if (!pagina) return res.status(404).end();
  const arq = preparada(pagina).arquivos.get(String(req.params.arquivo || '').replace(/\.\w+$/, ''));
  if (!arq) return res.status(404).end();
  res.set({ 'Content-Type': arq.tipo, 'Cache-Control': 'public, max-age=31536000, immutable', 'X-Content-Type-Options': 'nosniff' });
  res.send(arq.bytes);
});

publico.get('/p/:slug/c/:cardId', async (req, res) => {
  const pagina = await publicada(req.params.slug);
  if (!pagina) return res.status(404).send('Página não encontrada');
  const cardId = String(req.params.cardId || '').slice(0, 40);
  const card = preparada(pagina).cfg.cards.find(c => c.id === cardId);
  const destino = presell.urlSegura(card?.url);
  if (!destino) return res.status(404).send('Botão sem destino');
  const origem = presell.ORIGENS.includes(req.query.o) ? req.query.o : undefined;
  contar(pagina, 'clique', req, { cardId, origem });
  res.set('Referrer-Policy', 'no-referrer');
  res.redirect(302, destino);
});

/* ── Painel ──────────────────────────────────────────────────────────────── */

/** Os últimos `n` dias (do mais antigo a hoje), no fuso do painel. */
function ultimosDias(n) {
  const hoje = Date.now();
  return Array.from({ length: n }, (_, i) => new Date(hoje - (n - 1 - i) * 86_400_000).toLocaleDateString('en-CA', { timeZone: FUSO }));
}

/** Visitas e cliques (7d/30d), únicos (7d), cliques por botão (30d) e visitas dos últimos 14 dias. */
async function estatisticas(ids) {
  const mapa = new Map(ids.map(id => [id, STATS_VAZIO()]));
  if (!ids.length) return mapa;
  const [linhas, porDia, unicos] = await Promise.all([
    sql`
      select pagina_id, tipo, card_id,
        count(*) filter (where criado_em >= now() - interval '7 days')::int as d7,
        count(*)::int as d30
      from presell_eventos where pagina_id = any(${ids}::uuid[]) and criado_em >= now() - interval '30 days'
      group by pagina_id, tipo, card_id`,
    sql`
      select pagina_id, to_char((criado_em at time zone ${FUSO})::date, 'YYYY-MM-DD') as dia, count(*)::int as n
      from presell_eventos where pagina_id = any(${ids}::uuid[]) and tipo = 'visita' and criado_em >= now() - interval '15 days'
      group by 1, 2`,
    sql`
      select pagina_id, count(distinct visitante) filter (where visitante <> '')::int as n
      from presell_eventos where pagina_id = any(${ids}::uuid[]) and tipo = 'visita' and criado_em >= now() - interval '7 days'
      group by 1`,
  ]).catch(() => [[], [], []]);
  for (const l of linhas) {
    const e = mapa.get(l.paginaId); if (!e) continue;
    if (l.tipo === 'visita') { e.views7d += l.d7; e.views30d += l.d30; }
    else { e.clicks7d += l.d7; e.clicks30d += l.d30; if (l.cardId) e.byCard[l.cardId] = (e.byCard[l.cardId] || 0) + l.d30; }
  }
  const dias = ultimosDias(14);
  for (const l of porDia) {
    const e = mapa.get(l.paginaId); const i = dias.indexOf(l.dia);
    if (e && i >= 0) e.spark[i] = l.n;
  }
  for (const l of unicos) { const e = mapa.get(l.paginaId); if (e) e.uniques7d = l.n; }
  return mapa;
}

function formatar(p, req, stats) {
  const raiz = raizPublica(req);
  return {
    id: p.id, nome: p.nome, template: p.template, config: presell.normalizarConfig(p.config),
    slug: p.slug, publicada: p.publicada,
    url: p.publicada && p.slug ? `${raiz}/p/${p.slug}` : null,
    stats: stats || STATS_VAZIO(),
    criadoEm: p.criadoEm, atualizadoEm: p.atualizadoEm,
  };
}

const erro = (status, mensagem) => Object.assign(new Error(mensagem), { status });

/** Confere o corpo e devolve { nome, template, config, publicada, slug } ou lança. */
function lerCorpo(req) {
  const b = req.body || {};
  if (JSON.stringify(b.config || {}).length > MAX_CONFIG_BYTES) throw erro(413, 'A página está grande demais — use imagens menores ou menos imagens.');
  const nome = String(b.nome || b.name || '').trim().slice(0, 80) || 'Página sem nome';
  const template = presell.TEMPLATES.includes(b.template) ? b.template : 'clean';
  const cfg = presell.normalizarConfig(b.config || {});
  const publicadaAgora = b.publicada === true;
  let slug = b.slug == null ? null : String(b.slug).trim().toLowerCase();
  if (slug === '') slug = null;
  if (slug && !SLUG.test(slug)) throw erro(400, 'Endereço: de 3 a 48 letras minúsculas, números ou hífen (sem começar/terminar com hífen).');
  if (publicadaAgora && !slug) throw erro(400, 'Escolha um endereço (slug) para publicar a página.');
  return { nome, template, config: sql.json(cfg), publicada: publicadaAgora, slug };
}

const enderecoEmUso = e => String(e.message).includes('presell_pages_slug_key');

async function daPessoa(req) {
  if (!ehUuid(req.params.id)) return null;
  const [p] = await sql`select * from presell_pages where id = ${req.params.id} and usuario_id = ${req.user.id}`;
  return p || null;
}

painel.get('/', async (req, res) => {
  const linhas = await sql`select * from presell_pages where usuario_id = ${req.user.id} order by atualizado_em desc`;
  const stats = await estatisticas(linhas.map(p => p.id));
  res.json({ itens: linhas.map(p => formatar(p, req, stats.get(p.id))), max: MAX_PAGINAS, raiz: `${raizPublica(req)}/p/` });
});

painel.get('/modelos', (req, res) => {
  res.json({
    modelos: presell.MODELOS.map(m => {
      const cfg = m.make();
      return { id: m.id, label: m.label, description: m.description, config: cfg, html: presell.construirHtml(cfg, { previa: true }) };
    }),
  });
});

/** Um modelo de partida (para a tela montar uma página nova). */
painel.get('/modelo/:template', (req, res) => {
  const t = presell.TEMPLATES.includes(req.params.template) ? req.params.template : 'clean';
  res.json({ template: t, config: presell.doModelo(t) });
});

/** O endereço está livre? (a página atual não conta como "em uso"). */
painel.get('/endereco', async (req, res) => {
  const slug = String(req.query.slug || '').trim().toLowerCase();
  if (!SLUG.test(slug)) return res.json({ slug, valido: false, livre: false });
  const [p] = await sql`select id from presell_pages where slug = ${slug}`;
  res.json({ slug, valido: true, livre: !p || (ehUuid(req.query.id) && p.id === req.query.id) });
});

/** Monta o HTML (não salva). `modo: 'arquivo'` é o HTML para baixar; o padrão, a prévia do painel. */
painel.post('/preview', (req, res) => {
  const cfg = presell.normalizarConfig(req.body?.config || {});
  res.type('html').send(presell.construirHtml(cfg, { previa: req.body?.modo !== 'arquivo' }));
});

painel.post('/', async (req, res) => {
  const [{ n }] = await sql`select count(*)::int as n from presell_pages where usuario_id = ${req.user.id}`;
  if (n >= MAX_PAGINAS) return res.status(409).json({ error: `Você já tem ${MAX_PAGINAS} páginas. Apague uma para criar outra.` });
  let dados; try { dados = lerCorpo(req); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  try {
    const [p] = await sql`insert into presell_pages ${sql({ usuarioId: req.user.id, ...dados })} returning *`;
    res.status(201).json({ pagina: formatar(p, req) });
  } catch (e) {
    if (enderecoEmUso(e)) return res.status(409).json({ error: 'Esse endereço já está em uso. Escolha outro.' });
    throw e;
  }
});

painel.put('/:id', async (req, res) => {
  if (!ehUuid(req.params.id)) return res.status(404).json({ error: 'Página não encontrada' });
  let dados; try { dados = lerCorpo(req); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  try {
    const [p] = await sql`update presell_pages set ${sql({ ...dados, atualizadoEm: new Date() })}
      where id = ${req.params.id} and usuario_id = ${req.user.id} returning *`;
    if (!p) return res.status(404).json({ error: 'Página não encontrada' });
    cache.delete(p.id);
    const stats = await estatisticas([p.id]);
    res.json({ pagina: formatar(p, req, stats.get(p.id)) });
  } catch (e) {
    if (enderecoEmUso(e)) return res.status(409).json({ error: 'Esse endereço já está em uso. Escolha outro.' });
    throw e;
  }
});

painel.delete('/:id', async (req, res) => {
  if (!ehUuid(req.params.id)) return res.status(404).json({ error: 'Página não encontrada' });
  const [p] = await sql`delete from presell_pages where id = ${req.params.id} and usuario_id = ${req.user.id} returning id`;
  if (!p) return res.status(404).json({ error: 'Página não encontrada' });
  cache.delete(p.id);
  res.json({ ok: true });
});

/** Cópia da página (fora do ar e sem endereço: publique quando quiser). */
painel.post('/:id/duplicar', async (req, res) => {
  const p = await daPessoa(req);
  if (!p) return res.status(404).json({ error: 'Página não encontrada' });
  const [{ n }] = await sql`select count(*)::int as n from presell_pages where usuario_id = ${req.user.id}`;
  if (n >= MAX_PAGINAS) return res.status(409).json({ error: `Você já tem ${MAX_PAGINAS} páginas. Apague uma para criar outra.` });
  const [nova] = await sql`insert into presell_pages ${sql({
    usuarioId: req.user.id, nome: `${p.nome} (cópia)`.slice(0, 80), template: p.template,
    config: sql.json(presell.normalizarConfig(p.config)), publicada: false, slug: null,
  })} returning *`;
  res.status(201).json({ pagina: formatar(nova, req) });
});

const NOME_ORIGEM = {
  instagram: 'Instagram', tiktok: 'TikTok', facebook: 'Facebook', whatsapp: 'WhatsApp', telegram: 'Telegram',
  x: 'X / Twitter', youtube: 'YouTube', google: 'Google', qrcode: 'QR Code', direto: 'Direto / app', outro: 'Outros sites',
};

/** Desempenho de uma página: totais (e o período anterior), série por dia, origens, aparelhos, botões e horários. */
painel.get('/:id/estatisticas', async (req, res) => {
  const p = await daPessoa(req);
  if (!p) return res.status(404).json({ error: 'Página não encontrada' });
  const dias = [7, 30, 90].includes(Number(req.query.dias)) ? Number(req.query.dias) : 30;
  const desde = sql`now() - make_interval(days => ${dias})`;
  const [totais, anterior, serie, origens, aparelhos, botoes, horas] = await Promise.all([
    sql`select
          count(*) filter (where tipo = 'visita')::int as visitas,
          count(distinct visitante) filter (where tipo = 'visita' and visitante <> '')::int as unicos,
          count(*) filter (where tipo = 'clique')::int as cliques
        from presell_eventos where pagina_id = ${p.id} and criado_em >= ${desde}`,
    sql`select
          count(*) filter (where tipo = 'visita')::int as visitas,
          count(*) filter (where tipo = 'clique')::int as cliques
        from presell_eventos where pagina_id = ${p.id}
          and criado_em >= now() - make_interval(days => ${dias * 2}) and criado_em < ${desde}`,
    sql`select to_char((criado_em at time zone ${FUSO})::date, 'YYYY-MM-DD') as dia,
          count(*) filter (where tipo = 'visita')::int as visitas,
          count(distinct visitante) filter (where tipo = 'visita' and visitante <> '')::int as unicos,
          count(*) filter (where tipo = 'clique')::int as cliques
        from presell_eventos where pagina_id = ${p.id} and criado_em >= now() - make_interval(days => ${dias + 1})
        group by 1`,
    sql`select coalesce(nullif(origem, ''), 'direto') as origem,
          count(*) filter (where tipo = 'visita')::int as visitas,
          count(*) filter (where tipo = 'clique')::int as cliques
        from presell_eventos where pagina_id = ${p.id} and criado_em >= ${desde}
        group by 1`,
    sql`select coalesce(nullif(dispositivo, ''), 'celular') as dispositivo, count(*)::int as visitas
        from presell_eventos where pagina_id = ${p.id} and tipo = 'visita' and criado_em >= ${desde}
        group by 1`,
    sql`select card_id, count(*)::int as cliques
        from presell_eventos where pagina_id = ${p.id} and tipo = 'clique' and criado_em >= ${desde}
        group by 1`,
    sql`select extract(hour from criado_em at time zone ${FUSO})::int as hora, count(*)::int as visitas
        from presell_eventos where pagina_id = ${p.id} and tipo = 'visita' and criado_em >= ${desde}
        group by 1`,
  ]);
  const t = totais[0] || { visitas: 0, unicos: 0, cliques: 0 };
  const porDia = new Map(serie.map(l => [l.dia, l]));
  const cfg = presell.normalizarConfig(p.config);
  const cliquesDe = new Map(botoes.map(b => [b.cardId, b.cliques]));
  const porHora = Array(24).fill(0);
  for (const h of horas) if (h.hora >= 0 && h.hora < 24) porHora[h.hora] = h.visitas;
  res.json({
    dias,
    totais: { ...t, ctr: t.visitas ? (t.cliques / t.visitas) * 100 : null },
    anterior: anterior[0] || { visitas: 0, cliques: 0 },
    serie: ultimosDias(dias).map(dia => ({ dia, visitas: porDia.get(dia)?.visitas || 0, unicos: porDia.get(dia)?.unicos || 0, cliques: porDia.get(dia)?.cliques || 0 })),
    origens: origens
      .map(o => ({ origem: o.origem, nome: NOME_ORIGEM[o.origem] || o.origem, visitas: o.visitas, cliques: o.cliques }))
      .sort((a, b) => b.visitas - a.visitas || b.cliques - a.cliques),
    aparelhos: aparelhos.sort((a, b) => b.visitas - a.visitas),
    // Os botões que existem hoje (na ordem da página) e os cliques de botões já apagados.
    botoes: [
      ...cfg.cards.map(c => ({ cardId: c.id, titulo: c.title || 'Botão sem título', kind: c.kind, cliques: cliquesDe.get(c.id) || 0, existe: true })),
      ...botoes.filter(b => b.cardId && !cfg.cards.some(c => c.id === b.cardId)).map(b => ({ cardId: b.cardId, titulo: 'Botão apagado', kind: 'link', cliques: b.cliques, existe: false })),
    ],
    horas: porHora,
  });
});

/** QR Code do link publicado, para imprimir ou postar. */
painel.get('/:id/qrcode', async (req, res) => {
  const p = await daPessoa(req);
  if (!p) return res.status(404).json({ error: 'Página não encontrada' });
  if (!p.publicada || !p.slug) return res.status(400).json({ error: 'Publique a página para ter o QR Code.' });
  const url = `${raizPublica(req)}/p/${p.slug}?utm_source=qrcode`;
  const png = await QRCode.toDataURL(url, { width: 720, margin: 2, errorCorrectionLevel: 'M' });
  res.json({ url, png });
});

module.exports = { publico, painel };
