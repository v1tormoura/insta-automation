'use strict';

/**
 * Presell — páginas de link na bio / pré-venda.
 *
 *   publico  GET /p/:slug            página publicada (conta a visita)
 *            GET /p/:slug/c/:cardId  clique num botão → conta e redireciona
 *   painel   GET    /presell          lista as páginas (com visitas/cliques)
 *            POST   /presell          cria
 *            PUT    /presell/:id      salva
 *            DELETE /presell/:id      apaga
 *            POST   /presell/preview  monta o HTML da prévia (não salva)
 */

const express = require('express');
const { sql, ehUuid } = require('../db');
const config = require('../config');
const presell = require('../services/presell');

const publico = express.Router();
const painel = express.Router();

const baseDaApi = req => config.publicUrl || `${req.protocol}://${req.get('host')}`;
/** Raiz pública do domínio (sem o /api): a página fica em DOMINIO/p/<slug>. */
const raizPublica = req => baseDaApi(req).replace(/\/api$/, '');
const SLUG = /^[a-z0-9](?:[a-z0-9-]{1,46}[a-z0-9])?$/;
const MAX_CONFIG_BYTES = 3 * 1024 * 1024;
const MAX_PAGINAS = 50;

/* ── Público ─────────────────────────────────────────────────────────────── */

publico.get('/p/:slug', async (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const [pagina] = await sql`select * from presell_pages where slug = ${slug} and publicada = true`.catch(() => []);
  if (!pagina) return res.status(404).type('html').send('<meta charset=utf-8><body style="font-family:sans-serif;background:#0b0b12;color:#fff;display:grid;place-items:center;height:100vh;margin:0">Página não encontrada.</body>');
  sql`insert into presell_eventos ${sql({ paginaId: pagina.id, tipo: 'visita' })}`.catch(() => {});
  const cfg = presell.normalizarConfig(pagina.config);
  const base = raizPublica(req);
  const html = presell.construirHtml(cfg, { linkDe: c => `${base}/p/${slug}/c/${c.id}` });
  res.type('html').send(html);
});

publico.get('/p/:slug/c/:cardId', async (req, res) => {
  const slug = String(req.params.slug || '').toLowerCase();
  const cardId = String(req.params.cardId || '').slice(0, 16);
  const [pagina] = await sql`select * from presell_pages where slug = ${slug} and publicada = true`.catch(() => []);
  if (!pagina) return res.status(404).send('Página não encontrada');
  const cfg = presell.normalizarConfig(pagina.config);
  const card = cfg.cards.find(c => c.id === cardId);
  const destino = presell.urlSegura(card?.url);
  if (!destino) return res.status(404).send('Botão sem destino');
  sql`insert into presell_eventos ${sql({ paginaId: pagina.id, tipo: 'clique', cardId })}`.catch(() => {});
  res.redirect(302, destino);
});

/* ── Painel ──────────────────────────────────────────────────────────────── */

/** Visitas e cliques (7d/30d) e cliques por botão (30d) de um conjunto de páginas. */
async function estatisticas(ids) {
  const vazio = () => ({ views7d: 0, clicks7d: 0, views30d: 0, clicks30d: 0, byCard: {} });
  const mapa = new Map(ids.map(id => [id, vazio()]));
  if (!ids.length) return mapa;
  const linhas = await sql`
    select pagina_id, tipo, card_id,
      count(*) filter (where criado_em >= now() - interval '7 days')::int as d7,
      count(*) filter (where criado_em >= now() - interval '30 days')::int as d30
    from presell_eventos where pagina_id = any(${ids}::uuid[])
    group by pagina_id, tipo, card_id`.catch(() => []);
  for (const l of linhas) {
    const e = mapa.get(l.paginaId); if (!e) continue;
    if (l.tipo === 'visita') { e.views7d += l.d7; e.views30d += l.d30; }
    else { e.clicks7d += l.d7; e.clicks30d += l.d30; if (l.cardId) e.byCard[l.cardId] = (e.byCard[l.cardId] || 0) + l.d30; }
  }
  return mapa;
}

function formatar(p, base, stats) {
  const raiz = base.replace(/\/api$/, '');
  return {
    id: p.id, nome: p.nome, template: p.template, config: p.config,
    slug: p.slug, publicada: p.publicada,
    url: p.publicada && p.slug ? `${raiz}/p/${p.slug}` : null,
    stats: stats || { views7d: 0, clicks7d: 0, views30d: 0, clicks30d: 0, byCard: {} },
    criadoEm: p.criadoEm, atualizadoEm: p.atualizadoEm,
  };
}

/** Confere o corpo e devolve { nome, template, config, publicada, slug } ou lança. */
function lerCorpo(req) {
  const b = req.body || {};
  if (JSON.stringify(b.config || {}).length > MAX_CONFIG_BYTES) {
    const e = new Error('A página está grande demais — use imagens menores.'); e.status = 400; throw e;
  }
  const nome = String(b.nome || b.name || '').trim().slice(0, 80) || 'Página sem nome';
  const template = presell.TEMPLATES.includes(b.template) ? b.template : 'clean';
  const config = presell.normalizarConfig(b.config || {});
  const publicada = b.publicada === true;
  let slug = b.slug == null ? null : String(b.slug).trim().toLowerCase();
  if (slug === '') slug = null;
  if (slug && !SLUG.test(slug)) {
    const e = new Error('Endereço: de 3 a 48 letras minúsculas, números ou hífen (sem começar/terminar com hífen).'); e.status = 400; throw e;
  }
  if (publicada && !slug) {
    const e = new Error('Escolha um endereço (slug) para publicar a página.'); e.status = 400; throw e;
  }
  return { nome, template, config: sql.json(config), publicada, slug };
}

painel.get('/', async (req, res) => {
  const linhas = await sql`select * from presell_pages where usuario_id = ${req.user.id} order by atualizado_em desc`;
  const stats = await estatisticas(linhas.map(p => p.id));
  const base = baseDaApi(req);
  res.json({ itens: linhas.map(p => formatar(p, base, stats.get(p.id))), max: MAX_PAGINAS });
});

painel.post('/', async (req, res) => {
  const [{ n }] = await sql`select count(*)::int as n from presell_pages where usuario_id = ${req.user.id}`;
  if (n >= MAX_PAGINAS) return res.status(400).json({ error: `Limite de ${MAX_PAGINAS} páginas.` });
  let dados; try { dados = lerCorpo(req); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
  try {
    const [p] = await sql`insert into presell_pages ${sql({ usuarioId: req.user.id, ...dados })} returning *`;
    res.status(201).json({ pagina: formatar(p, baseDaApi(req)) });
  } catch (e) {
    if (String(e.message).includes('presell_pages_slug_key')) return res.status(409).json({ error: 'Esse endereço já está em uso. Escolha outro.' });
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
    res.json({ pagina: formatar(p, baseDaApi(req)) });
  } catch (e) {
    if (String(e.message).includes('presell_pages_slug_key')) return res.status(409).json({ error: 'Esse endereço já está em uso. Escolha outro.' });
    throw e;
  }
});

painel.delete('/:id', async (req, res) => {
  if (!ehUuid(req.params.id)) return res.status(404).json({ error: 'Página não encontrada' });
  const [p] = await sql`delete from presell_pages where id = ${req.params.id} and usuario_id = ${req.user.id} returning id`;
  if (!p) return res.status(404).json({ error: 'Página não encontrada' });
  res.json({ ok: true });
});

/** Monta o HTML da prévia (não salva). Os botões vão direto ao destino. */
painel.post('/preview', (req, res) => {
  const cfg = presell.normalizarConfig(req.body?.config || {});
  res.type('html').send(presell.construirHtml(cfg));
});

/** Um modelo de partida (para a tela montar uma página nova). */
painel.get('/modelo/:template', (req, res) => {
  const t = presell.TEMPLATES.includes(req.params.template) ? req.params.template : 'clean';
  res.json({ template: t, config: presell.doModelo(t) });
});

module.exports = { publico, painel };
