'use strict';

/**
 * Publicar numa conta conectada por senha (instagrapi): o mesmo preparo de
 * mídia do caminho oficial (metadados limpos, formato de Reel), mas a mídia
 * vai por CAMINHO de arquivo ao serviço Python, nunca por URL.
 */

process.env.ENCRYPTION_KEY = '0'.repeat(63) + '1';

jest.mock('../src/services/instagrapiAPI');
jest.mock('../src/services/videoProcessor', () => ({
  isVideo: jest.fn(() => true),
  convertToReelFormat: jest.fn(),
  jpegParaInstagram: jest.fn(),
}));

const fs = require('fs');
const path = require('path');
const banco = require('./helpers/banco');
const { sql } = banco;
const instagrapi = require('../src/services/instagrapiAPI');
const { convertToReelFormat, jpegParaInstagram, isVideo } = require('../src/services/videoProcessor');
const publicarInstagrapi = require('../src/services/publicarInstagrapi');
const accounts = require('../src/repos/accounts');

const uploads = path.resolve(__dirname, '../uploads');
const SETTINGS_NOVO = { versao: 2 };

let pasta, original, convertido, conta;

beforeAll(() => fs.mkdirSync(uploads, { recursive: true }));

beforeEach(async () => {
  await banco.limpar();
  jest.clearAllMocks();
  isVideo.mockReturnValue(true);
  pasta = fs.mkdtempSync(path.join(uploads, 'teste-instagrapi-'));
  original = path.join(pasta, 'original.mp4');
  convertido = path.join(pasta, 'convertido.mp4');
  fs.writeFileSync(original, 'original');
  convertToReelFormat.mockImplementation(async () => { fs.writeFileSync(convertido, 'convertido'); return convertido; });
  jpegParaInstagram.mockImplementation(async entrada => { const p = `${entrada}.jpg`; fs.writeFileSync(p, 'jpeg'); return p; });
  instagrapi.statusDaSessao.mockResolvedValue({ loaded: true, pending: null });

  const linha = await banco.criarConta({
    username: 'loja', provider: 'instagrapi', igUserId: '1',
    instagrapiSettings: JSON.stringify({ versao: 1 }),
  });
  [conta] = await accounts.porIds([linha.id]);
});

afterEach(() => fs.rmSync(pasta, { recursive: true, force: true }));
afterAll(() => sql.end());

test('reel: converte o vídeo e publica pelo caminho absoluto, não por URL', async () => {
  instagrapi.publicarReel.mockResolvedValue({ media_id: '111', settings: SETTINGS_NOVO });
  const post = { id: 'p1', media: path.relative(uploads, original), caption: 'legenda' };

  const r = await publicarInstagrapi.publicar(conta, post);

  expect(r).toEqual({ mediaId: '111', permalink: null });
  expect(convertToReelFormat).toHaveBeenCalledWith(original, { limparMetadados: true, quality: 'high' });
  expect(instagrapi.publicarReel).toHaveBeenCalledWith(conta.id, convertido, 'legenda', null);
  // a sessão devolvida pelo serviço (ela muda com o tempo) foi salva de volta
  const [salva] = await accounts.porIds([conta.id]);
  expect(JSON.parse(salva.instagrapiSettings)).toEqual(SETTINGS_NOVO);
});

test('reel: carrega a sessão antes de publicar quando o serviço não a tem em memória', async () => {
  instagrapi.statusDaSessao.mockResolvedValue({ loaded: false, pending: null });
  instagrapi.publicarReel.mockResolvedValue({ media_id: '1', settings: null });
  await publicarInstagrapi.publicar(conta, { id: 'p', media: path.relative(uploads, original) });
  expect(instagrapi.carregarSessao).toHaveBeenCalledWith(conta.id, { versao: 1 }, undefined);
});

test('reel: sem sessão gravada, recusa sem chamar o serviço', async () => {
  const linha = await banco.criarConta({ username: 'semsessao', provider: 'instagrapi', igUserId: '2' });
  const [semSessao] = await accounts.porIds([linha.id]);
  await expect(publicarInstagrapi.publicar(semSessao, { id: 'p', media: path.relative(uploads, original) }))
    .rejects.toThrow(/conecte de novo/);
  expect(instagrapi.publicarReel).not.toHaveBeenCalled();
});

test('foto: converte para JPEG e publica como post', async () => {
  isVideo.mockReturnValue(false);
  instagrapi.publicarPost.mockResolvedValue({ media_id: '222', settings: SETTINGS_NOVO });
  const r = await publicarInstagrapi.publicar(conta, { id: 'p2', media: path.relative(uploads, original), caption: 'foto' });
  expect(r.mediaId).toBe('222');
  expect(instagrapi.publicarPost).toHaveBeenCalledWith(conta.id, expect.stringContaining('.jpg'), 'foto');
});

test('story de vídeo e de imagem vão para a chamada certa', async () => {
  isVideo.mockReturnValue(true);
  instagrapi.publicarStory.mockResolvedValue({ media_id: '333', settings: null });
  const r1 = await publicarInstagrapi.publicar(conta, { id: 's1', media: path.relative(uploads, original), postType: 'story' });
  expect(r1.mediaId).toBe('333');
  expect(instagrapi.publicarStory).toHaveBeenCalledWith(conta.id, convertido);

  isVideo.mockReturnValue(false);
  const r2 = await publicarInstagrapi.publicar(conta, { id: 's2', media: path.relative(uploads, original), postType: 'story' });
  expect(r2.mediaId).toBe('333');
  expect(instagrapi.publicarStory).toHaveBeenLastCalledWith(conta.id, expect.stringContaining('.jpg'));
});

test('legenda de Reel acima do limite: recusa antes de chamar o serviço', async () => {
  const post = { id: 'p', media: path.relative(uploads, original), caption: 'x'.repeat(2201) };
  await expect(publicarInstagrapi.publicar(conta, post)).rejects.toThrow(/2\.200 caracteres/);
  expect(instagrapi.publicarReel).not.toHaveBeenCalled();
});

test('mídia apagada da Biblioteca: recusa com o código certo', async () => {
  await expect(publicarInstagrapi.publicar(conta, { id: 'p', media: 'nao-existe.mp4' }))
    .rejects.toMatchObject({ code: 'MIDIA_APAGADA' });
});

test('sessão expirada: marca a conta para reconectar e o erro chega com o código', async () => {
  instagrapi.publicarReel.mockRejectedValue(Object.assign(new Error('expirou'), { code: 'SESSION_EXPIRED' }));
  const post = { id: 'p', media: path.relative(uploads, original) };
  await expect(publicarInstagrapi.publicar(conta, post)).rejects.toMatchObject({ code: 'SESSION_EXPIRED' });
  const [salva] = await accounts.porIds([conta.id]);
  expect(salva.healthStatus).toBe('token_invalido');
  expect(salva.lastError).toMatch(/conecte de novo/);
});

test('ação bloqueada pelo Instagram: não mexe na saúde da conta (pode ser só desta publicação)', async () => {
  instagrapi.publicarReel.mockRejectedValue(Object.assign(new Error('bloqueado'), { code: 'ACTION_BLOCKED' }));
  const post = { id: 'p', media: path.relative(uploads, original) };
  await expect(publicarInstagrapi.publicar(conta, post)).rejects.toThrow();
  const [salva] = await accounts.porIds([conta.id]);
  expect(salva.healthStatus).toBe('ativa');
});

test('capa ausente não derruba a publicação do Reel', async () => {
  instagrapi.publicarReel.mockResolvedValue({ media_id: '1', settings: null });
  const post = { id: 'p', media: path.relative(uploads, original), cover: 'capa-que-nao-existe.jpg' };
  const r = await publicarInstagrapi.publicar(conta, post);
  expect(r.mediaId).toBe('1');
  expect(instagrapi.publicarReel).toHaveBeenCalledWith(conta.id, convertido, '', null);
});

test('comentar: usa a sessão da conta e salva a sessão devolvida', async () => {
  instagrapi.comentar.mockResolvedValue({ comment_id: '999', settings: SETTINGS_NOVO });
  const r = await publicarInstagrapi.comentar(conta, '111_7', 'legal!');
  expect(r).toBe('999');
  expect(instagrapi.comentar).toHaveBeenCalledWith(conta.id, '111_7', 'legal!');
  const [salva] = await accounts.porIds([conta.id]);
  expect(JSON.parse(salva.instagrapiSettings)).toEqual(SETTINGS_NOVO);
});
