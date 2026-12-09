'use strict';

/** A Meta recebe somente a cópia higienizada do Reel. */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const { FFMPEG_BIN } = require('../src/services/ffmpegBin');
const publicacao = require('../src/services/publicacao');
const { GraphError } = require('../src/services/instagramAPI');
const { publicar } = require('../src/services/publicar');

const UPLOADS = path.resolve(__dirname, '../uploads');
const nome = `teste-recusado-${Date.now()}.mp4`;
const capitulos = path.join(UPLOADS, `${nome}.ffmeta`);
const conta = { id: 'c1', username: 'loja', igUserId: '1784', accessToken: 'T', _idConferido: true };

beforeAll(() => {
  fs.mkdirSync(UPLOADS, { recursive: true });
  fs.writeFileSync(capitulos, ';FFMETADATA1\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=0\nEND=500\ntitle=capitulo-da-origem\n');
  execFileSync(FFMPEG_BIN || 'ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=d=1:s=540x960', '-f', 'lavfi', '-i', 'sine=d=1',
    '-f', 'ffmetadata', '-i', capitulos, '-map_chapters', '2', '-metadata:s:a:0', 'language=por',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', '-shortest', '-metadata', 'comment=metadado-da-origem', path.join(UPLOADS, nome)]);
  global.fetch = jest.fn(async () => ({ ok: true, status: 200, text: async () => JSON.stringify({ id: '1784', user_id: '1784' }) }));
});
afterAll(() => {
  fs.rmSync(path.join(UPLOADS, nome), { force: true });
  fs.rmSync(capitulos, { force: true });
});

test('ERROR com capa → tenta sem a capa e reutiliza a cópia limpa', async () => {
  const urls = [];
  const espiao = jest.spyOn(publicacao, 'publicarNoInstagram').mockImplementation(async (c, { midia }) => {
    urls.push(midia.url);
    const dados = JSON.parse(execFileSync('ffprobe', [
      '-v', 'error', '-show_format', '-show_streams', '-show_chapters', '-of', 'json', midia.arquivo,
    ], { encoding: 'utf8' }));
    expect(dados.format.tags).not.toHaveProperty('comment');
    expect(dados.streams.map(s => s.codec_type)).toEqual(['video', 'audio']);
    expect(dados.streams[1].tags?.language).not.toBe('por');
    expect(dados.chapters).toEqual([]);
    if (urls.length === 1) throw new GraphError({ message: 'A Meta não conseguiu processar a mídia: ERROR', code: 9 }, 400);
    return { mediaId: 'M1', permalink: null };
  });
  const r = await publicar(conta, { id: 'p1', postType: 'reel', media: nome, cover: 'capa.jpg', caption: 'oi' });
  expect(r.mediaId).toBe('M1');
  expect(urls).toHaveLength(2);
  expect(urls[0]).not.toContain(nome);
  expect(urls[0]).toBe(urls[1]);
  const biblioteca = JSON.parse(execFileSync('ffprobe', [
    '-v', 'error', '-show_format', '-of', 'json', path.join(UPLOADS, nome),
  ], { encoding: 'utf8' }));
  expect(biblioteca.format.tags.comment).toBe('metadado-da-origem');
  expect(urls[1]).toMatch(/processed\/.+\.mp4$/);
  const refeito = path.join(UPLOADS, urls[1].slice(urls[1].indexOf('processed/')));
  expect(fs.existsSync(refeito)).toBe(false);
  espiao.mockRestore();
}, 60000);

test('outro erro (token, etc.) não tenta de novo', async () => {
  const espiao = jest.spyOn(publicacao, 'publicarNoInstagram').mockRejectedValue(new GraphError({ message: 'Invalid OAuth access token', code: 190 }, 400));
  await expect(publicar(conta, { id: 'p2', postType: 'reel', media: nome })).rejects.toThrow('Invalid OAuth');
  expect(espiao).toHaveBeenCalledTimes(1);
  espiao.mockRestore();
});


test('falha na limpeza impede envio do original', async () => {
  const invalido = `invalido-${nome}`;
  fs.writeFileSync(path.join(UPLOADS, invalido), 'arquivo inválido');
  const espiao = jest.spyOn(publicacao, 'publicarNoInstagram');
  try {
    await expect(publicar(conta, { id: 'p3', postType: 'reel', media: invalido })).rejects.toThrow('metadados limpos');
    expect(espiao).not.toHaveBeenCalled();
    expect(fs.readFileSync(path.join(UPLOADS, invalido), 'utf8')).toBe('arquivo inválido');
  } finally {
    espiao.mockRestore();
    fs.rmSync(path.join(UPLOADS, invalido), { force: true });
  }
}, 60000);
