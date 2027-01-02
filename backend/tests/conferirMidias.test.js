'use strict';

/** Mídia que a Meta recusaria é barrada ao criar o envio, e não na hora de publicar. */

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const banco = require('./helpers/banco');
const { FFMPEG_BIN } = require('../src/services/ffmpegBin');
const { createPost } = require('../src/controllers/postController');

const uploads = path.resolve(__dirname, '../uploads');
let pasta, rel, conta;
const ffmpeg = (...args) => execFileSync(FFMPEG_BIN, ['-hide_banner', '-v', 'error', '-y', ...args]);

beforeAll(async () => {
  fs.mkdirSync(uploads, { recursive: true });
  pasta = fs.mkdtempSync(path.join(uploads, 'teste-conferir-'));
  rel = n => path.relative(uploads, path.join(pasta, n));
  for (const [nome, s] of [['curto.mp4', 1], ['bom.mp4', 4], ['longo.mp4', 61]]) {
    ffmpeg('-f', 'lavfi', '-i', `color=c=blue:s=90x160:r=5:d=${s}`, '-pix_fmt', 'yuv420p', path.join(pasta, nome));
  }
  ffmpeg('-f', 'lavfi', '-i', 'color=c=blue:s=90x160', '-frames:v', '1', path.join(pasta, 'foto.jpg'));
  fs.writeFileSync(path.join(pasta, 'quebrado.mp4'), 'não é vídeo');
  await banco.limpar();
  conta = await banco.criarConta({ username: 'loja' });
});
afterAll(async () => { fs.rmSync(pasta, { recursive: true, force: true }); await banco.sql.end(); });

async function postar(nomes, body = {}) {
  const ids = [];
  for (const n of nomes) ids.push((await banco.criarMidia({ filename: rel(n) })).id);
  const r = { code: 200 };
  await createPost(await banco.req({
    body: { accounts: JSON.stringify([conta.id]), mediaIds: JSON.stringify(ids), intervalMinutes: '30', ...body },
  }), { status(c) { r.code = c; return this; }, json(c) { r.corpo = c; return this; } });
  return r;
}

test('diz qual mídia tem problema e por quê, e não cria o envio', async () => {
  const r = await postar(['bom.mp4', 'curto.mp4', 'quebrado.mp4', 'sumiu.mp4', 'foto.jpg']);
  expect(r.code).toBe(400);
  expect(r.corpo.problemas).toEqual([
    { posicao: 1, motivo: 'vídeo de 1 s. O Reel precisa de pelo menos 3 s' },
    { posicao: 2, motivo: 'arquivo corrompido ou em formato não suportado' },
    { posicao: 3, motivo: 'o arquivo não está mais no servidor' },
  ]);
  expect(r.corpo.error).toMatch(/^Mídia 2: vídeo de 1 s/);
  expect(await banco.sql`select 1 from jobs`).toHaveLength(0);
});

test('o limite de duração é o do formato', async () => {
  expect((await postar(['longo.mp4'])).code).toBe(200);
  const r = await postar(['longo.mp4'], { postType: 'story' });
  expect(r.corpo.problemas[0].motivo).toBe('vídeo de 61 s. O Story aceita até 60 s');
});

test('legenda acima de 2.200 caracteres é recusada; a variação conta pelo que vai sair', async () => {
  expect((await postar(['bom.mp4'], { caption: 'a'.repeat(2201) })).corpo.error).toMatch(/2\.201 caracteres/);
  expect((await postar(['bom.mp4'], { caption: `{${'a'.repeat(1500)}|${'b'.repeat(1500)}}` })).code).toBe(200);
});
