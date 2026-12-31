'use strict';

/**
 * A publicação no fluxo do Publicador (publicacao.js), contra uma Meta simulada.
 *
 *   reel            → container com video_url (a Meta baixa o arquivo), espera
 *                     FINISHED, media_publish, permalink
 *   story / foto    → video_url | image_url
 *   não pronto      → o media_publish volta a esperar o processamento
 *   resposta perdida→ confere o container antes de publicar de novo (nunca duas vezes)
 *   EXPIRED         → descarta o container e cria outro
 *   erro da conta   → falha na hora, sem nova tentativa
 */

const publicacao = require('../src/services/publicacao');
const { GraphError } = require('../src/services/instagramAPI');

/* Token "EAA…" = Login do Facebook, o único que a Meta documenta pro upload
   resumable (rupload.facebook.com) — ver o comentário de cabeEnvioDireto em
   publicacao.js. As contas por Login do Instagram puro (token "IG…", sem
   esse prefixo) têm seu próprio describe mais abaixo. */
const conta = { id: 'c1', username: 'loja', igUserId: '1784', accessToken: 'EAATOKEN' };
let chamadas, roteiro;

function responder(corpo, status = 200) {
  return { ok: status < 400, status, text: async () => JSON.stringify(corpo) };
}

beforeEach(() => {
  publicacao._memoria.ipFuncionou = 0;
  chamadas = [];
  roteiro = { status: ['FINISHED'], publicar: [], containers: 0 };
  publicacao._tempo.esperar = async () => {};
  global.fetch = jest.fn(async (url, opcoes = {}) => {
    const u = String(url);
    const corpo = opcoes.body instanceof URLSearchParams ? Object.fromEntries(opcoes.body)
      : typeof opcoes.body === 'string' ? JSON.parse(opcoes.body) : null;
    chamadas.push({ url: u, metodo: opcoes.method || 'GET', corpo, json: opcoes.headers?.['Content-Type'] === 'application/json' });
    if (u.includes('/media_publish')) {
      const r = roteiro.publicar.shift();
      if (r === 'rede') throw new TypeError('fetch failed');
      if (r) return responder({ error: r }, 400);
      return responder({ id: 'MIDIA_NO_AR', config_issue: roteiro.problemaDaMeta });
    }
    if (/\/1784\/media\?/.test(u)) return responder({ data: [{ id: 'ACHADA', caption: 'oi', timestamp: new Date().toISOString() }] });
    if (u.includes('/1784/media')) {
      if (roteiro.containerFalha) return responder({ error: roteiro.containerFalha }, 400);
      roteiro.containers++;
      return responder({ id: `C${roteiro.containers}` });
    }
    if (/\/C\d+\?/.test(u)) {
      const s = roteiro.status.length > 1 ? roteiro.status.shift() : roteiro.status[0];
      return responder({ status_code: s });
    }
    if (u.includes('/MIDIA_NO_AR?') || u.includes('/ACHADA?')) {
      if (roteiro.erroNaConferencia) throw new TypeError('fetch failed');
      const caption = roteiro.legendasLidas ? roteiro.legendasLidas.shift() : roteiro.semLegenda ? undefined : 'oi';
      return responder({ permalink: 'https://instagram.com/reel/x', caption });
    }
    return responder({ error: { message: 'rota inesperada ' + u } }, 404);
  });
});

const reel = { tipo: 'REEL', midia: { kind: 'video', url: 'https://x/uploads/v.mp4' }, legenda: 'oi', capaUrl: 'https://x/uploads/capa.jpg' };

test('reel: video_url, espera FINISHED, publica e busca o permalink', async () => {
  roteiro.status = ['IN_PROGRESS', 'IN_PROGRESS', 'FINISHED'];
  const r = await publicacao.publicarNoInstagram(conta, reel);
  expect(r).toEqual({ mediaId: 'MIDIA_NO_AR', permalink: 'https://instagram.com/reel/x' });
  const criar = chamadas[0];
  expect(criar.json).toBe(false);
  expect(criar.corpo).toMatchObject({ media_type: 'REELS', video_url: 'https://x/uploads/v.mp4', caption: 'oi', cover_url: 'https://x/uploads/capa.jpg', share_to_feed: 'true' });
  expect(criar.corpo.upload_type).toBeUndefined();
  expect(chamadas.filter(c => /\/C1\?/.test(c.url))).toHaveLength(3);
  expect(chamadas.find(c => c.url.includes('media_publish')).corpo).toMatchObject({ creation_id: 'C1' });
});

test('reel sem capa usa o quadro (thumb_offset)', async () => {
  await publicacao.publicarNoInstagram(conta, { ...reel, capaUrl: null, thumbOffsetMs: 1500 });
  expect(chamadas[0].corpo.thumb_offset).toBe('1500');
  expect(chamadas[0].corpo.cover_url).toBeUndefined();
});

test('story de vídeo e foto do feed', async () => {
  await publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'video', url: 'https://x/s.mp4' } });
  expect(chamadas[0].corpo).toMatchObject({ media_type: 'STORIES', video_url: 'https://x/s.mp4' });
  chamadas.length = 0;
  await publicacao.publicarNoInstagram(conta, { tipo: 'IMAGE', midia: { kind: 'image', url: 'https://x/f.jpg' }, legenda: 'l' });
  expect(chamadas[0].corpo).toMatchObject({ image_url: 'https://x/f.jpg', caption: 'l' });
  expect(chamadas[0].corpo.media_type).toBeUndefined();
});

test('"ainda não pronto" no media_publish volta a esperar e publica', async () => {
  roteiro.publicar = [{ message: 'Media is not ready', code: 9007, error_subcode: 2207027 }];
  const r = await publicacao.publicarNoInstagram(conta, reel);
  expect(r.mediaId).toBe('MIDIA_NO_AR');
  expect(chamadas.filter(c => c.url.includes('media_publish'))).toHaveLength(2);
});

test('resposta do media_publish perdida e container PUBLISHED: não publica de novo', async () => {
  roteiro.publicar = ['rede'];
  roteiro.status = ['FINISHED', 'PUBLISHED'];
  const r = await publicacao.publicarNoInstagram(conta, reel);
  expect(r.mediaId).toBe('ACHADA');
  expect(chamadas.filter(c => c.url.includes('media_publish'))).toHaveLength(1);
});

test('container EXPIRED: cria outro e publica', async () => {
  roteiro.status = ['EXPIRED', 'FINISHED'];
  const r = await publicacao.publicarNoInstagram(conta, reel);
  expect(r.mediaId).toBe('MIDIA_NO_AR');
  expect(roteiro.containers).toBe(2);
});

test('erro da conta (token) falha na hora, sem nova tentativa', async () => {
  roteiro.containerFalha = { message: 'Invalid OAuth access token', type: 'OAuthException', code: 190 };
  await expect(publicacao.publicarNoInstagram(conta, reel)).rejects.toBeInstanceOf(GraphError);
  expect(roteiro.containers).toBe(0);
  expect(chamadas).toHaveLength(1);
});

test('erro passageiro tenta até 5 vezes', async () => {
  roteiro.containerFalha = { message: 'An unexpected error has occurred', code: 2 };
  await expect(publicacao.publicarNoInstagram(conta, reel)).rejects.toThrow('unexpected');
  expect(chamadas).toHaveLength(publicacao.MAX_TENTATIVAS);
});

test('sem token: recusa antes de chamar a Meta', async () => {
  await expect(publicacao.publicarNoInstagram({ username: 'x' }, reel)).rejects.toMatchObject({ code: 'SEM_TOKEN' });
  expect(chamadas).toHaveLength(0);
});

/* ── Envio direto do vídeo (upload resumable) ───────────────────────────────
   Todo Reel voltava ERROR quando a Meta não alcançava o domínio para baixar o
   vídeo. Agora o arquivo vai direto para ela; a URL fica de reserva. */
describe('envio direto do vídeo', () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  let arquivo;
  beforeAll(() => {
    arquivo = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'pub-')), 'v.mp4');
    fs.writeFileSync(arquivo, Buffer.alloc(2048, 7));
  });
  const reelDireto = () => ({ ...reel, midia: { ...reel.midia, arquivo } });
  // Sem legenda o vídeo vai direto primeiro (com legenda, vai pela URL — ver abaixo).
  const reelDiretoSemLegenda = () => ({ ...reelDireto(), legenda: '', capaUrl: null });
  const uploads = () => chamadas.filter(c => c.url.includes('rupload.facebook.com'));

  function comUpload(resposta) {
    const original = global.fetch;
    global.fetch = jest.fn(async (url, opcoes = {}) => {
      if (String(url).includes('rupload.facebook.com')) {
        chamadas.push({ url: String(url), metodo: opcoes.method, cabecalhos: opcoes.headers, corpo: null });
        if (resposta === 'rede') throw new TypeError('fetch failed');
        return resposta;
      }
      return original(url, opcoes);
    });
  }

  test('reel sem legenda: container resumable, o arquivo vai para a Meta e publica', async () => {
    comUpload(responder({ success: true, message: 'Upload successful' }));
    const r = await publicacao.publicarNoInstagram(conta, reelDiretoSemLegenda());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    const criar = chamadas.find(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST');
    expect(criar.corpo).toMatchObject({ media_type: 'REELS', upload_type: 'resumable', share_to_feed: 'true' });
    expect(criar.corpo.video_url).toBeUndefined();
    expect(uploads()).toHaveLength(1);
    expect(uploads()[0].url).toMatch(/\/ig-api-upload\/v\d+\.\d+\/C1$/);
    expect(uploads()[0].cabecalhos).toMatchObject({ Authorization: 'OAuth EAATOKEN', offset: '0', file_size: '2048' });
  });

  test('upload recusado: a mesma tentativa segue pela URL (o jeito antigo)', async () => {
    comUpload(responder({ debug_info: { retriable: false, type: 'ProcessingFailedError', message: 'Request processing failed' } }, 400));
    const r = await publicacao.publicarNoInstagram(conta, reelDiretoSemLegenda());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
    expect(criados[0].upload_type).toBe('resumable');
    expect(criados[1]).toMatchObject({ video_url: 'https://x/uploads/v.mp4' });
  });

  test('upload direto recusado com mensagem de token: o token ACABOU de funcionar pra criar o container — cai pra URL, não desiste da conta', async () => {
    // O container (que exige o token de verdade) foi criado com sucesso —
    // só o passo de ENVIAR OS BYTES falhou, com uma mensagem que bate no
    // regex de "token inválido". Antes isso desistia na hora e marcava a
    // conta como caída; agora, como o token acabou de provar que funciona,
    // cai pro jeito da URL em vez de declarar a conta ruim à toa.
    comUpload(responder({ error: { message: 'Error validating access token: Session has expired' } }, 400));
    const r = await publicacao.publicarNoInstagram(conta, reelDiretoSemLegenda());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
    expect(criados).toHaveLength(2);
    expect(criados[0].upload_type).toBe('resumable');
    expect(criados[1]).toMatchObject({ video_url: 'https://x/uploads/v.mp4' });
  });

  test('ERROR no vídeo enviado direto: tenta na hora pela URL', async () => {
    comUpload(responder({ success: true }));
    roteiro.status = ['ERROR', 'FINISHED'];
    const r = await publicacao.publicarNoInstagram(conta, reelDiretoSemLegenda());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
    expect(criados).toHaveLength(2);
    expect(criados[1].video_url).toBe('https://x/uploads/v.mp4');
  });

  test('foto continua pela URL (a API não aceita upload direto de imagem)', async () => {
    comUpload(responder({ success: true }));
    await publicacao.publicarNoInstagram(conta, { tipo: 'IMAGE', midia: { kind: 'image', url: 'https://x/f.jpg', arquivo }, legenda: 'l' });
    expect(uploads()).toHaveLength(0);
    expect(chamadas[0].corpo).toMatchObject({ image_url: 'https://x/f.jpg' });
  });

  test('a Meta publicou sem a legenda: o resultado avisa e o próximo Reel com legenda vai primeiro pela URL', async () => {
    comUpload(responder({ success: true }));
    roteiro.semLegenda = true;
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r).toMatchObject({ mediaId: 'MIDIA_NO_AR', semLegenda: true });
    chamadas.length = 0;
    roteiro.semLegenda = false;
    const r2 = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r2.semLegenda).toBeUndefined();
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
    expect(criados[0]).toMatchObject({ video_url: 'https://x/uploads/v.mp4', caption: 'oi' });
    expect(uploads()).toHaveLength(0);
  });

  test.each(['A', '🎁'])('envia a legenda de um caractere %s sem alteração e confirma a leitura', async legenda => {
    roteiro.legendasLidas = [legenda];
    const r = await publicacao.publicarNoInstagram(conta, {
      ...reelDireto(), legenda, capaUrl: 'https://x/uploads/capa.jpg',
    });
    const criar = chamadas.find(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST');
    expect(criar.corpo).toMatchObject({ caption: legenda, cover_url: 'https://x/uploads/capa.jpg' });
    expect(r).toEqual({ mediaId: 'MIDIA_NO_AR', permalink: expect.any(String) });
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(1);
  });

  test('CAPTION_NOT_ATTACHED prevalece sobre leitura inconsistente e não republica', async () => {
    roteiro.problemaDaMeta = 'CAPTION_NOT_ATTACHED';
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r).toMatchObject({ mediaId: 'MIDIA_NO_AR', semLegenda: true });
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(1);
  });

  test('legenda aparece na releitura sem uma segunda publicação', async () => {
    roteiro.legendasLidas = ['', 'oi'];
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r.semLegenda).toBeUndefined();
    expect(chamadas.filter(c => c.url.includes('/MIDIA_NO_AR?'))).toHaveLength(2);
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(1);
  });

  test('legenda demora a aparecer: a conferência espera até a 5ª leitura antes de desistir', async () => {
    // Antes eram só 3 chances (0, 2s, 5s) — a Meta demorando mais que isso
    // pra refletir a legenda já virava "sem legenda" por engano.
    roteiro.legendasLidas = ['', '', '', '', 'oi'];
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r.semLegenda).toBeUndefined();
    expect(chamadas.filter(c => c.url.includes('/MIDIA_NO_AR?'))).toHaveLength(5);
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(1);
  });

  test('erro nas leituras pós-publicação gera aviso de conferência, sem republicar', async () => {
    roteiro.erroNaConferencia = true;
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r).toMatchObject({ mediaId: 'MIDIA_NO_AR', legendaNaoVerificada: true });
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(1);
  });

  test('Reel com legenda: erro da URL não dispara upload direto nem publicação', async () => {
    comUpload(responder({ success: true }));
    roteiro.status = ['ERROR'];
    await expect(publicacao.publicarNoInstagram(conta, reelDireto())).rejects.toThrow('processar a mídia');
    expect(uploads()).toHaveLength(0);
    expect(chamadas.filter(c => c.url.includes('/media_publish'))).toHaveLength(0);
  });

  test('o container do envio direto vai em JSON, com o token no cabeçalho', async () => {
    let pedido;
    const original = global.fetch;
    global.fetch = jest.fn(async (url, opcoes = {}) => {
      if (/\/1784\/media$/.test(String(url)) && typeof opcoes.body === 'string' && !pedido) pedido = opcoes;
      if (String(url).includes('rupload.facebook.com')) return responder({ success: true });
      return original(url, opcoes);
    });
    await publicacao.publicarNoInstagram(conta, reelDiretoSemLegenda());
    expect(pedido.headers).toMatchObject({ 'Content-Type': 'application/json', Authorization: 'Bearer EAATOKEN' });
    expect(JSON.parse(pedido.body)).toMatchObject({ media_type: 'REELS', upload_type: 'resumable' });
  });

  test('reel com capa e sem legenda continua pela URL com a capa', async () => {
    comUpload(responder({ success: true }));
    await publicacao.publicarNoInstagram(conta, { ...reelDireto(), legenda: '' });
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST');
    expect(criados[0].corpo).toMatchObject({ cover_url: reel.capaUrl, video_url: reel.midia.url });
    expect(uploads()).toHaveLength(0);
  });

  test('reel COM legenda vai pela URL (como o Nexora antigo), não pelo envio direto', async () => {
    comUpload(responder({ success: true }));
    const r = await publicacao.publicarNoInstagram(conta, reelDireto());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
    expect(criados).toEqual([expect.objectContaining({ video_url: 'https://x/uploads/v.mp4', caption: 'oi' })]);
    expect(uploads()).toHaveLength(0);
  });

  test('reel com legenda: domínio e IP recusam → encerra sem upload direto', async () => {
    const reserva = require('../src/services/enderecoReserva');
    const antes = reserva._deps.resolve4;
    reserva._cache.clear();
    reserva._deps.resolve4 = async () => ['54.38.1.2'];
    try {
      comUpload(responder({ success: true }));
      roteiro.status = ['ERROR', 'ERROR'];
      const dom = 'https://painel.exemplo/api/uploads/v.mp4';
      await expect(publicacao.publicarNoInstagram(conta, { ...reelDireto(), midia: { kind: 'video', url: dom, arquivo }, capaUrl: null })).rejects.toThrow('processar a mídia');
      const criados = chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
      expect(criados[0]).toMatchObject({ video_url: dom, caption: 'oi' });
      expect(criados[1]).toMatchObject({ video_url: 'http://54.38.1.2/api/uploads/v.mp4', caption: 'oi' });
      expect(criados).toHaveLength(2);
      expect(uploads()).toHaveLength(0);
    } finally {
      reserva._deps.resolve4 = antes;
    }
  });

  test('story em vídeo também vai direto', async () => {
    comUpload(responder({ success: true }));
    await publicacao.publicarNoInstagram(conta, { tipo: 'STORY', midia: { kind: 'video', url: 'https://x/s.mp4', arquivo } });
    expect(chamadas[0].corpo).toMatchObject({ media_type: 'STORIES', upload_type: 'resumable' });
    expect(uploads()).toHaveLength(1);
  });

  /* O upload resumable (rupload.facebook.com) não é documentado pela Meta
     pro Login do Instagram puro — só Facebook/Unified Login. Uma conta com
     token "IG…" (sem o prefixo "EAA") nunca deve tentar o envio direto: vai
     direto pela URL, sem a volta extra (e sem risco de a Meta recusar o
     upload com uma mensagem que parece "token inválido"). */
  test('story em vídeo numa conta por Login do Instagram: vai direto pela URL, sem tentar o upload resumable', async () => {
    const contaInstagram = { ...conta, accessToken: 'IGTOKEN' };
    comUpload(responder({ success: true }));
    const r = await publicacao.publicarNoInstagram(contaInstagram, { tipo: 'STORY', midia: { kind: 'video', url: 'https://x/s.mp4', arquivo } });
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    expect(uploads()).toHaveLength(0);
    expect(chamadas[0].corpo).toMatchObject({ media_type: 'STORIES', video_url: 'https://x/s.mp4' });
  });

  test('reel sem legenda numa conta por Login do Instagram: também vai direto pela URL', async () => {
    const contaInstagram = { ...conta, accessToken: 'IGTOKEN' };
    comUpload(responder({ success: true }));
    await publicacao.publicarNoInstagram(contaInstagram, reelDiretoSemLegenda());
    expect(uploads()).toHaveLength(0);
    expect(chamadas[0].corpo).toMatchObject({ video_url: 'https://x/uploads/v.mp4' });
  });

  test('ERROR na URL numa conta por Login do Instagram: não tenta o envio direto como último recurso', async () => {
    const contaInstagram = { ...conta, accessToken: 'IGTOKEN' };
    comUpload(responder({ success: true }));
    roteiro.status = ['ERROR', 'ERROR'];
    await expect(publicacao.publicarNoInstagram(contaInstagram, reelDiretoSemLegenda())).rejects.toThrow('processar a mídia');
    expect(uploads()).toHaveLength(0);
  });
});

describe('plano B: a Meta não baixa pelo domínio → tenta pelo IP da VPS', () => {
  const reserva = require('../src/services/enderecoReserva');
  const DOMINIO = 'https://painel.exemplo/api/uploads';
  const criados = () => chamadas.filter(c => /\/1784\/media$/.test(c.url) && c.metodo === 'POST').map(c => c.corpo);
  let resolve4Original;
  beforeEach(() => {
    reserva._cache.clear();
    resolve4Original = reserva._deps.resolve4;
    reserva._deps.resolve4 = async () => ['54.38.1.2'];
  });
  afterEach(() => { reserva._deps.resolve4 = resolve4Original; });

  const foto = () => ({ tipo: 'IMAGE', midia: { kind: 'image', url: `${DOMINIO}/fotos/a%20b.jpg` }, legenda: 'l' });

  test('foto: ERROR pelo domínio → a mesma tentativa vai por http://IP/api/uploads', async () => {
    roteiro.status = ['ERROR', 'FINISHED'];
    const r = await publicacao.publicarNoInstagram(conta, foto());
    expect(r.mediaId).toBe('MIDIA_NO_AR');
    expect(criados().map(c => c.image_url)).toEqual([`${DOMINIO}/fotos/a%20b.jpg`, 'http://54.38.1.2/api/uploads/fotos/a%20b.jpg']);
    expect(publicacao._memoria.ipFuncionou).toBeGreaterThan(0);
  });

  test('funcionou pelo IP: a próxima já começa por ele', async () => {
    publicacao._memoria.ipFuncionou = Date.now();
    await publicacao.publicarNoInstagram(conta, foto());
    expect(criados().map(c => c.image_url)).toEqual(['http://54.38.1.2/api/uploads/fotos/a%20b.jpg']);
  });

  test('IP lembrado mas falhou: volta ao domínio e esquece o IP', async () => {
    publicacao._memoria.ipFuncionou = Date.now();
    roteiro.status = ['ERROR', 'FINISHED'];
    await publicacao.publicarNoInstagram(conta, foto());
    expect(criados().map(c => c.image_url)).toEqual(['http://54.38.1.2/api/uploads/fotos/a%20b.jpg', `${DOMINIO}/fotos/a%20b.jpg`]);
    expect(publicacao._memoria.ipFuncionou).toBe(0);
  });

  test('os dois recusam: o erro diz o que foi tentado', async () => {
    roteiro.status = ['ERROR'];
    await expect(publicacao.publicarNoInstagram(conta, foto()))
      .rejects.toThrow(/não conseguiu processar a mídia: ERROR — tentado: URL do domínio, URL pelo IP/);
    expect(criados()).toHaveLength(2);
  });

  test('reel com capa: vídeo e capa pelo IP quando o domínio falha', async () => {
    roteiro.status = ['ERROR', 'FINISHED'];
    await publicacao.publicarNoInstagram(conta, { ...reel, midia: { kind: 'video', url: `${DOMINIO}/v.mp4` }, capaUrl: `${DOMINIO}/capa.jpg` });
    expect(criados()[1]).toMatchObject({ video_url: 'http://54.38.1.2/api/uploads/v.mp4', cover_url: 'http://54.38.1.2/api/uploads/capa.jpg', caption: 'oi' });
  });

  test('sem registro A (ou URL de fora): nada muda, falha como antes', async () => {
    reserva._deps.resolve4 = async () => { throw new Error('ENODATA'); };
    roteiro.status = ['ERROR'];
    await expect(publicacao.publicarNoInstagram(conta, foto())).rejects.toThrow(/processar a mídia: ERROR$/);
    expect(criados()).toHaveLength(1);
  });
});

describe('enderecoReserva', () => {
  const reserva = require('../src/services/enderecoReserva');
  let original;
  beforeEach(() => { reserva._cache.clear(); original = reserva._deps.resolve4; reserva._deps.resolve4 = async () => ['54.38.1.2']; });
  afterEach(() => { reserva._deps.resolve4 = original; delete process.env.IP_PUBLICO; });

  test('só /api/uploads do domínio ganha reserva', async () => {
    expect(await reserva.reservaDe('https://d.ex/api/uploads/x.jpg?v=1')).toBe('http://54.38.1.2/api/uploads/x.jpg?v=1');
    expect(await reserva.reservaDe('https://d.ex/outra/x.jpg')).toBeNull();
    expect(await reserva.reservaDe('http://54.38.1.2/api/uploads/x.jpg')).toBeNull();
    expect(await reserva.reservaDe(null)).toBeNull();
    expect(await reserva.reservaDe('lixo')).toBeNull();
  });

  test('IP_PUBLICO no .env manda', async () => {
    process.env.IP_PUBLICO = '10.20.30.40';
    expect(await reserva.reservaDe('https://d.ex/api/uploads/x.jpg')).toBe('http://10.20.30.40/api/uploads/x.jpg');
  });
});
