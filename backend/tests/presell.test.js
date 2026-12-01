'use strict';

/** Presell: o renderizador não deixa entrar nada cru, e o fluxo publicar →
 *  visitar → clicar conta visitas e cliques e redireciona ao destino real. */

const http = require('http');
const banco = require('./helpers/banco');
const { sql } = banco;
const presell = require('../src/services/presell');

describe('saneamento e renderização (sem banco)', () => {
  test('texto entra escapado — nada de HTML/script injetado', () => {
    const cfg = presell.normalizarConfig({ name: '<script>alert(1)</script>', bio: 'oi "quotes" & <b>', cards: [] });
    const html = presell.construirHtml(cfg);
    expect(html).not.toContain('<script>alert(1)');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('&amp;');
  });

  test('link só http(s); javascript:/data: caem fora', () => {
    const cfg = presell.normalizarConfig({ cards: [
      { kind: 'link', title: 'bom', url: 'https://ex.com/a' },
      { kind: 'link', title: 'ruim', url: 'javascript:alert(1)' },
    ] });
    expect(cfg.cards[0].url).toBe('https://ex.com/a');
    expect(cfg.cards[1].url).toBe('');
  });

  test('avatar só data URL de imagem; cor só #hex', () => {
    expect(presell.normalizarConfig({ avatar: 'https://ex.com/a.jpg' }).avatar).toBeNull();
    expect(presell.normalizarConfig({ avatar: 'data:image/png;base64,AAAA' }).avatar).toBe('data:image/png;base64,AAAA');
    expect(presell.normalizarConfig({ theme: { bg: 'red; }body{x' } }).theme.bg).toBe('#0b0b12');
    expect(presell.normalizarConfig({ theme: { accent: '#12ab34' } }).theme.accent).toBe('#12ab34');
  });

  test('os botões viram links de clique quando se passa linkDe', () => {
    const cfg = presell.normalizarConfig(presell.doModelo('telegram_privacy'));
    cfg.cards[0].url = 'https://t.me/x';
    const html = presell.construirHtml(cfg, { linkDe: c => `https://nex/p/s/c/${c.id}` });
    expect(html).toContain(`https://nex/p/s/c/${cfg.cards[0].id}`);
    expect(html).not.toContain('https://t.me/x'); // o destino real fica escondido atrás do clique
  });

  test('os 3 modelos montam configuração válida', () => {
    for (const t of presell.TEMPLATES) {
      const cfg = presell.normalizarConfig(presell.doModelo(t));
      expect(cfg.cards.length).toBeGreaterThan(0);
      expect(presell.construirHtml(cfg)).toContain('<!doctype html>');
    }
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
    app.use('/presell', (req, _res, next) => { req.user = { id: req.headers['x-user'] || banco.DONO_ID }; next(); }, express.json({ limit: '5mb' }), rotas.painel);
    srv = http.createServer(app).listen(0);
    base = `http://127.0.0.1:${srv.address().port}`;
  });
  afterAll(async () => { srv.close(); await sql.end(); });

  const pedir = (caminho, opcoes = {}) => fetch(base + caminho, { redirect: 'manual', headers: { 'content-type': 'application/json' }, ...opcoes });

  test('publicar → visitar → clicar conta tudo e redireciona', async () => {
    const modelo = await (await pedir('/presell/modelo/telegram_privacy')).json();
    modelo.config.cards[0].url = 'https://t.me/exemplo';
    const criada = await (await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'Bio', template: 'telegram_privacy', slug: 'bio-teste', publicada: true, config: modelo.config }) })).json();
    expect(criada.pagina.url).toContain('/p/bio-teste');
    const cardId = modelo.config.cards[0].id;

    expect((await pedir('/p/bio-teste')).status).toBe(200);
    expect((await pedir('/p/nao-existe')).status).toBe(404);

    const clique = await pedir(`/p/bio-teste/c/${cardId}`);
    expect(clique.status).toBe(302);
    expect(clique.headers.get('location')).toBe('https://t.me/exemplo');
    expect((await pedir(`/p/bio-teste/c/${modelo.config.cards[1].id}`)).status).toBe(404); // card sem url

    const lista = await (await pedir('/presell')).json();
    expect(lista.itens[0].stats).toMatchObject({ views7d: 1, clicks7d: 1 });
    expect(lista.itens[0].stats.byCard[cardId]).toBe(1);
  });

  test('endereço duplicado é recusado; publicar sem endereço também', async () => {
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', slug: 'bio-teste', publicada: true, config: {} }) })).status).toBe(409);
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', publicada: true, config: {} }) })).status).toBe(400);
    expect((await pedir('/presell', { method: 'POST', body: JSON.stringify({ nome: 'x', template: 'clean', slug: 'Com Maiúscula', publicada: false, config: {} }) })).status).toBe(400);
  });

  test('cada usuário só vê e mexe nas próprias páginas', async () => {
    const lista = await (await pedir('/presell', { headers: { 'content-type': 'application/json', 'x-user': outroId } })).json();
    expect(lista.itens).toEqual([]); // o outro usuário não vê a página do dono
    const id = (await (await pedir('/presell')).json()).itens[0].id;
    expect((await pedir(`/presell/${id}`, { method: 'DELETE', headers: { 'content-type': 'application/json', 'x-user': outroId } })).status).toBe(404);
  });
});
