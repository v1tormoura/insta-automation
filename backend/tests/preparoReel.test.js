'use strict';

jest.mock('../src/services/publicacao', () => ({ publicarNoInstagram: jest.fn() }));
jest.mock('../src/services/midiaPorConta', () => ({
  prepararParaConta: jest.fn(),
  marcaDe: jest.fn(() => 'teste'),
}));
jest.mock('../src/services/videoProcessor', () => ({
  isVideo: jest.fn(() => true),
  convertToReelFormat: jest.fn(),
}));

const fs = require('fs');
const path = require('path');
const { publicar } = require('../src/services/publicar');
const reelPronto = require('../src/services/reelPronto');
const { publicarNoInstagram } = require('../src/services/publicacao');
const { prepararParaConta, marcaDe } = require('../src/services/midiaPorConta');
const { convertToReelFormat, isVideo } = require('../src/services/videoProcessor');

const uploads = path.resolve(__dirname, '../uploads');
const conta = { id: 'conta', username: 'loja' };
const flagOriginal = process.env.REEL_PREPARO_ANTIGO;
let pasta, original, convertido, post, raizCriada;

beforeAll(() => { raizCriada = fs.mkdirSync(uploads, { recursive: true }); });
afterAll(() => { if (raizCriada) fs.rmdirSync(raizCriada); });

beforeEach(() => {
  jest.resetAllMocks();
  isVideo.mockReturnValue(true);
  marcaDe.mockReturnValue('teste');
  pasta = fs.mkdtempSync(path.join(uploads, 'teste-reel-'));
  original = path.join(pasta, 'original.mp4');
  convertido = path.join(pasta, 'convertido.mp4');
  fs.writeFileSync(original, 'original');
  post = { id: 'post', media: path.relative(uploads, original), caption: '🎁' };
  prepararParaConta.mockResolvedValue({ caminho: post.media, proprio: false });
  convertToReelFormat.mockImplementation(async () => {
    fs.writeFileSync(convertido, 'convertido');
    return convertido;
  });
  publicarNoInstagram.mockResolvedValue({ mediaId: 'publicado' });
  delete process.env.REEL_PREPARO_ANTIGO;
});

afterEach(() => {
  fs.rmSync(pasta, { recursive: true });
  if (flagOriginal === undefined) delete process.env.REEL_PREPARO_ANTIGO;
  else process.env.REEL_PREPARO_ANTIGO = flagOriginal;
});

test('por padrão gera o arquivo limpo e envia a legenda original', async () => {
  await publicar(conta, post);
  expect(prepararParaConta).not.toHaveBeenCalled();
  expect(convertToReelFormat).toHaveBeenCalledWith(original, { limparMetadados: true, quality: 'high' });
  expect(publicarNoInstagram.mock.calls[0][1]).toMatchObject({ legenda: '🎁', midia: { arquivo: convertido } });
  await reelPronto.esvaziar();
  expect(fs.existsSync(convertido)).toBe(false);
});

test('modo antigo envia o original compatível por URL com a mesma legenda', async () => {
  process.env.REEL_PREPARO_ANTIGO = '1';
  await publicar(conta, post);
  expect(convertToReelFormat).not.toHaveBeenCalled();
  expect(publicarNoInstagram.mock.calls[0][1]).toMatchObject({
    legenda: '🎁', midia: { kind: 'video', url: expect.stringMatching(/\/original\.mp4$/) },
  });
  expect(publicarNoInstagram.mock.calls[0][1].midia.arquivo).toBeUndefined();
  expect(fs.existsSync(original)).toBe(true);
});

test('modo antigo converte após recusa no processamento e mantém a legenda', async () => {
  process.env.REEL_PREPARO_ANTIGO = '1';
  publicarNoInstagram.mockRejectedValueOnce(new Error('A Meta não conseguiu processar a mídia'));
  await publicar(conta, post);
  expect(convertToReelFormat).toHaveBeenCalledWith(original, { quality: 'high', sufixo: 'rteste' });
  expect(publicarNoInstagram.mock.calls[1][1]).toMatchObject({
    legenda: '🎁', midia: { url: expect.stringMatching(/\/convertido\.mp4$/) },
  });
  expect(fs.existsSync(convertido)).toBe(false);
});

test('teste isolado envia o original por URL e não converte se a Meta recusar', async () => {
  process.env.REEL_PREPARO_ANTIGO = 'original';
  publicarNoInstagram.mockRejectedValueOnce(new Error('A Meta não conseguiu processar a mídia'));
  await expect(publicar(conta, post)).rejects.toThrow('processar a mídia');
  expect(prepararParaConta).not.toHaveBeenCalled();
  expect(convertToReelFormat).not.toHaveBeenCalled();
  expect(publicarNoInstagram).toHaveBeenCalledTimes(1);
  expect(publicarNoInstagram.mock.calls[0][1]).toMatchObject({
    legenda: '🎁', midia: { url: expect.stringMatching(/\/original\.mp4$/) },
  });
  expect(publicarNoInstagram.mock.calls[0][1].midia.arquivo).toBeUndefined();
});
