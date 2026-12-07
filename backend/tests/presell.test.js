'use strict';

/** Presell: o renderizador não deixa entrar nada cru, e o fluxo publicar →
 *  visitar → clicar conta visitas, cliques, origens e aparelhos e redireciona
 *  ao destino real. */

const http = require('http');
const banco = require('./helpers/banco');
const { sql } = banco;
const presell = require('../src/services/presell');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const CELULAR = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Instagram 300.0';
const PC = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/126 Safari/537.36';

describe('saneamento e renderização (sem banco)', () => {
  test('texto entra escapado — nada de HTML/script injetado', () => {
    const html = presell.construirHtml({ name: '<script>alert(1)</script>', bio: 'oi "quotes" & <b>', footer: '</style><img onerror=x>', cards: [] });
    expect(html).not.toContain('<script>alert(1)');
    expect(html).not.toContain('<img onerror');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
  });

  test('link só http(s): sem protocolo vira https; javascript:/data: não viram link', () => {
    expect(presell.urlSegura('t.me/x')).toBe('https://t.me/x');
    expect(presell.urlSegura('https://ex.com/a')).toBe('https://ex.com/a');
    expect(presell.urlSegura('javascript:alert(1)')).toBeNull();
    expect(presell.urlSegura('data:text/html,oi')).toBeNull();
    const html = presell.construirHtml({ cards: [
      { id: 'bom', kind: 'link', title: 'bom', url: 'https://ex.com/a' },
      { id: 'ruim', kind: 'link', title: 'ruim', url: 'javascript:alert(1)' },
    ] });
    expect(html).toContain('href="https://ex.com/a"');
    expect(html).not.toContain('javascript:');
    expect(html).toContain('<div class="c"'); // o botão sem link vira um bloco, não um link
  });

  test('imagem só data URL de imagem; cor só #hex (curta vira longa)', () => {
    expect(presell.normalizarConfig({ avatar: 'https://ex.com/a.jpg' }).avatar).toBeNull();
    expect(presell.normalizarConfig({ avatar: 'data:image/svg+xml;base64,AAAA' }).avatar).toBeNull();
    expect(presell.normalizarConfig({ avatar: PNG }).avatar).toBe(PNG);
    expect(presell.normalizarConfig({ theme: { bg: 'red; }body{x' } }).theme.bg).toBe('#0b0b12');
    expect(presell.normalizarConfig({ theme: { accent: '#1A3' } }).theme.accent).toBe('#11aa33');
  });

  test('página antiga (sem os campos novos) ganha o padrão de tudo', () => {
    const cfg = presell.normalizarConfig({ name: 'Ana', cards: [{ id: 'x1', kind: 'telegram', title: 'Grupo', url: 'https://t.me/a' }], theme: { buttons: 'glass' } });
    expect(cfg.theme).toMatchObject({ buttons: 'glass', buttonLayout: 'card', highlightFx: 'pulse', animatedBg: false });
    expect(cfg.cards[0]).toMatchObject({ id: 'x1', image: null, highlight: false, buttonLayout: null });
    expect(cfg.gallery.enabled).toBe(false);
    expect(cfg.noindex).toBe(true);
    expect(cfg.socials).toEqual({ instagram: '', tiktok: '', x: '', youtube: '', telegram: '', whatsapp: '' });
  });

  test('id dos botões é estável (sem sortear de novo) e nunca repete', () => {
    const cfg = presell.normalizarConfig({ cards: [{ id: '<x>' }, { id: 'a' }, { id: 'a' }] });
    expect(cfg.cards.map(c => c.id)).toEqual(['c0', 'a', 'a-2']);
    expect(presell.normalizarConfig({ cards: [{ id: '<x>' }] }).cards[0].id).toBe('c0');
  });

  test('os botões viram links de clique quando se passa linkDe (e o botão fixo também)', () => {
    const cfg = presell.doModelo('hero');
    cfg.cards[0].url = 'https://t.me/x';
    const html = presell.construirHtml(cfg, { linkDe: c => `https://nex/p/s/c/${c.id}` });
    expect(html).toContain(`href="https://nex/p/s/c/${cfg.cards[0].id}"`);
    expect(html).toContain('id="st"'); // botão fixo do modelo Capa
    expect(html).not.toContain('https://t.me/x'); // o destino fica atrás do clique contado
  });

  test('contagem regressiva já sai com o valor de agora, e "Encerrada" depois do fim', () => {
    const agora = Date.parse('2026-01-01T00:00:00Z');
    const vale = presell.construirHtml({ countdown: { enabled: true, endsAt: '2026-01-02T01:02:03Z' } }, { now: agora });
    expect(vale).toContain('<b id="cd">1d 01:02:03</b>');
    const fim = presell.construirHtml({ countdown: { enabled: true, endsAt: '2025-12-31T00:00:00Z', endText: 'Acabou' } }, { now: agora });
    expect(fim).toContain('<b id="cd">Acabou</b>');
  });

  test('o aviso "abrir no navegador" só aparece sozinho na prévia; na página, só no app', () => {
    const cfg = { browserHint: { enabled: true, text: 'Abra no navegador' } };
    expect(presell.construirHtml(cfg, { previa: true })).toContain('<div id="bh">');
    const pagina = presell.construirHtml(cfg);
    expect(pagina).toContain('<div id="bh" hidden>');
    expect(pagina).toContain('Instagram|FBAN');
  });

  test('todos os modelos montam uma página válida, com botões', () => {
    expect(presell.TEMPLATES).toEqual(['hero', 'telegram_privacy', 'telegram', 'vip', 'promo', 'glass', 'gold', 'neon', 'lista', 'clean']);
    for (const t of presell.TEMPLATES) {
      const cfg = presell.normalizarConfig(presell.doModelo(t));
      expect(cfg.cards.length).toBeGreaterThan(0);
      expect(presell.construirHtml(cfg)).toMatch(/^<!doctype html>/);
    }
    expect(presell.doModelo('nao-existe').cards.map(c => c.kind)).toEqual(['link', 'telegram', 'whatsapp']); // clean
  });

  test('de onde veio a visita: utm, app do Instagram/TikTok, site e direto; robôs não contam', () => {
    expect(presell.origemDaVisita({ utm: 'ig' })).toBe('instagram');
    expect(presell.origemDaVisita({ utm: 'qrcode' })).toBe('qrcode');
    expect(presell.origemDaVisita({ ua: CELULAR })).toBe('instagram');
    expect(presell.origemDaVisita({ ua: 'x BytedanceWebview y' })).toBe('tiktok');
    expect(presell.origemDaVisita({ referer: 'https://l.facebook.com/l.php' })).toBe('facebook');
    expect(presell.origemDaVisita({ referer: 'https://exemplo.com/' })).toBe('outro');
    expect(presell.origemDaVisita({ ua: PC })).toBe('direto');
    expect(presell.dispositivoDe(CELULAR)).toBe('celular');
    expect(presell.dispositivoDe(PC)).toBe('computador');
    expect(presell.ehRobo('WhatsApp/2.23')).toBe(true);
    expect(presell.ehRobo('facebookexternalhit/1.1')).toBe(true);
    expect(presell.ehRobo(PC)).toBe(false);
  });
});

describe('ponta a ponta', () => {
  let srv, base, outroId;
  beforeAll(async () => {
    await banco.limpar();
    outroId = (await banco.criarUsuario()).id;
    const express = require('express');
    const rotas = require('../src/routes/presellRoutes');
    const app = express();
    app.use(rotas.publico);
    // quem é o usuário vem do header x-user (só no teste), para checar isolamento
    app.use('/presell', (req, _res, next) => { req.user = { id: req.headers['x-user'] || banco.DONO_ID }; next(); }, express.json({ limit: '10mb' }), rotas.painel);
    srv = http.createServer(app).listen(0);
    base = `http://127.0.0.1:${srv.address().port}`;
  });
  afterAll(async () => { srv.close(); await sql.end(); });

  const pedir = (caminho, opcoes = {}) => fetch(base + caminho, {
    redirect: 'manual', ...opcoes, headers: { 'content-type': 'application/json', 'user-agent': PC, ...(opcoes.headers || {}) },
  });
  const esperarGravar = () => new Promise(r => setTimeout(r, 120)); // as contagens gravam sem segurar a resposta

  let paginaId, cardId;

  test('publicar → visitar → clicar conta tudo (origem, aparelho, únicos) e redireciona', async () => {
    const modelo = await (await pedir('/presell/modelo/telegram_privacy')).json();
    modelo.config.cards[0].url = 't.me/exemplo';
    modelo.config.avatar = PNG;
    const criada = await (await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'Bio', template: 'telegram_privacy', slug: 'bio-teste', publicada: true, config: modelo.config }) })).json();
    expect(criada.pagina.url).toMatch(/\/p\/bio-teste$/);
    expect(criada.pagina.config.cards[0].url).toBe('t.me/exemplo'); // guardado como a pessoa digitou
    paginaId = criada.pagina.id;
    cardId = modelo.config.cards[0].id;

    const pagina = await pedir('/p/bio-teste?utm_source=instagram', { headers: { 'user-agent': CELULAR } });
    expect(pagina.status).toBe(200);
    expect(pagina.headers.get('content-security-policy')).toContain('sandbox');
    const html = await pagina.text();
    expect(html).toContain(`/p/bio-teste/c/${cardId}?o=instagram`);
    expect(html).not.toContain('data:image/png'); // a imagem vai à parte
    const img = html.match(/\/p\/bio-teste\/i\/([0-9a-f]{20})/);
    expect(img).toBeTruthy();
    expect(html).toContain('og:image');

    const arquivo = await pedir(`/p/bio-teste/i/${img[1]}`);
    expect(arquivo.status).toBe(200);
    expect(arquivo.headers.get('content-type')).toBe('image/png');
    expect(arquivo.headers.get('cache-control')).toContain('immutable');
    expect((await pedir('/p/bio-teste/i/00000000000000000000')).status).toBe(404);

    await pedir('/p/bio-teste'); // outra pessoa, no computador, direto
    await pedir('/p/bio-teste', { headers: { 'user-agent': 'WhatsApp/2.23.20' } }); // robô da prévia: não conta
    expect((await pedir('/p/nao-existe')).status).toBe(404);

    const clique = await pedir(`/p/bio-teste/c/${cardId}?o=instagram`, { headers: { 'user-agent': CELULAR } });
    expect(clique.status).toBe(302);
    expect(clique.headers.get('location')).toBe('https://t.me/exemplo');
    expect((await pedir(`/p/bio-teste/c/${modelo.config.cards[1].id}`)).status).toBe(404); // botão sem link
    await esperarGravar();

    const lista = await (await pedir('/presell')).json();
    expect(lista.itens[0].stats).toMatchObject({ views7d: 2, clicks7d: 1, uniques7d: 2 });
    expect(lista.itens[0].stats.byCard[cardId]).toBe(1);
    expect(lista.itens[0].stats.spark).toHaveLength(14);
    expect(lista.itens[0].stats.spark[13]).toBe(2);
  });

  test('estatísticas: série por dia, origens, aparelhos, botões e horários', async () => {
    const st = await (await pedir(`/presell/${paginaId}/estatisticas?dias=7`)).json();
    expect(st.dias).toBe(7);
    expect(st.totais).toMatchObject({ visitas: 2, unicos: 2, cliques: 1 });
    expect(st.totais.ctr).toBe(50);
    expect(st.serie).toHaveLength(7);
    expect(st.serie[6]).toMatchObject({ visitas: 2, cliques: 1 });
    expect(st.origens.find(o => o.origem === 'instagram')).toMatchObject({ visitas: 1, cliques: 1, nome: 'Instagram' });
    expect(st.origens.find(o => o.origem === 'direto')).toMatchObject({ visitas: 1 });
    expect(st.aparelhos.map(a => a.dispositivo).sort()).toEqual(['celular', 'computador']);
    expect(st.botoes[0]).toMatchObject({ cardId, cliques: 1, existe: true });
    expect(st.horas).toHaveLength(24);
    expect(st.horas.reduce((a, b) => a + b, 0)).toBe(2);
  });

  test('QR Code do link publicado, endereço livre e prévia/arquivo', async () => {
    const qr = await (await pedir(`/presell/${paginaId}/qrcode`)).json();
    expect(qr.url).toMatch(/\/p\/bio-teste\?utm_source=qrcode$/);
    expect(qr.png).toMatch(/^data:image\/png;base64,/);

    expect(await (await pedir('/presell/endereco?slug=bio-teste')).json()).toMatchObject({ valido: true, livre: false });
    expect(await (await pedir(`/presell/endereco?slug=bio-teste&id=${paginaId}`)).json()).toMatchObject({ livre: true });
    expect(await (await pedir('/presell/endereco?slug=outra-bio')).json()).toMatchObject({ valido: true, livre: true });
    expect(await (await pedir('/presell/endereco?slug=A')).json()).toMatchObject({ valido: false });

    const cfg = { browserHint: { enabled: true }, cards: [] };
    const previa = await (await pedir('/presell/preview', { method: 'POST', body: JSON.stringify({ config: cfg }) })).text();
    expect(previa).toContain('<div id="bh">');
    const arquivo = await (await pedir('/presell/preview', { method: 'POST', body: JSON.stringify({ config: cfg, modo: 'arquivo' }) })).text();
    expect(arquivo).toContain('<div id="bh" hidden>');

    const { modelos } = await (await pedir('/presell/modelos')).json();
    expect(modelos).toHaveLength(presell.TEMPLATES.length);
    expect(modelos[0]).toMatchObject({ id: 'hero', label: 'Capa com foto' });
    expect(modelos[0].html).toMatch(/^<!doctype html>/);
  });

  test('duplicar faz uma cópia fora do ar; salvar troca o que a página publicada mostra', async () => {
    const copia = await (await pedir(`/presell/${paginaId}/duplicar`, { method: 'POST' })).json();
    expect(copia.pagina).toMatchObject({ nome: 'Bio (cópia)', publicada: false, slug: null, url: null });

    const lista = await (await pedir('/presell')).json();
    const original = lista.itens.find(p => p.id === paginaId);
    const config = { ...original.config, name: 'Nome Novo' };
    const salva = await pedir(`/presell/${paginaId}`, { method: 'PUT', body: JSON.stringify({ nome: 'Bio', template: 'telegram_privacy', slug: 'bio-teste', publicada: true, config }) });
    expect(salva.status).toBe(200);
    expect(await (await pedir('/p/bio-teste')).text()).toContain('Nome Novo');
  });

  test('endereço duplicado é recusado; publicar sem endereço também; página grande demais', async () => {
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', slug: 'bio-teste', publicada: true, config: {} }) })).status).toBe(409);
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', publicada: true, config: {} }) })).status).toBe(400);
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', slug: 'Com Maiúscula', publicada: false, config: {} }) })).status).toBe(400);
    const grande = { bio: 'x'.repeat(10), lixo: 'a'.repeat(3 * 1024 * 1024 + 10) };
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', config: grande }) })).status).toBe(413);
  });

  test('cada usuário só vê e mexe nas próprias páginas', async () => {
    const outro = { 'x-user': outroId };
    const lista = await (await pedir('/presell', { headers: outro })).json();
    expect(lista.itens).toEqual([]); // o outro usuário não vê a página do dono
    expect((await pedir(`/presell/${paginaId}`, { method: 'DELETE', headers: outro })).status).toBe(404);
    expect((await pedir(`/presell/${paginaId}/estatisticas`, { headers: outro })).status).toBe(404);
    expect((await pedir(`/presell/${paginaId}/duplicar`, { method: 'POST', headers: outro })).status).toBe(404);
    expect((await pedir(`/presell/${paginaId}/qrcode`, { headers: outro })).status).toBe(404);
  });

  test('apagar tira a página do ar na hora', async () => {
    expect((await pedir(`/presell/${paginaId}`, { method: 'DELETE' })).status).toBe(200);
    expect((await pedir('/p/bio-teste')).status).toBe(404);
  });
});
