'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const banco = require('./helpers/banco');
const { nomeTemporario, pertenceAoEnvio, apagarDoEnvio } = require('../src/services/arquivosDoEnvio');

const uploads = path.resolve(__dirname, '../uploads');

test('apaga do disco somente o upload temporário do próprio envio', async () => {
  await banco.limpar();
  const nome = nomeTemporario(banco.DONO_ID, '.mp4');
  const arquivo = path.join(uploads, nome);
  await fs.mkdir(uploads, { recursive: true });
  await fs.writeFile(arquivo, 'temporário');
  try {
    expect(pertenceAoEnvio(banco.DONO_ID, `../${nome}`)).toBe(false);
    expect(pertenceAoEnvio(banco.DONO_ID, 'video-da-biblioteca.mp4')).toBe(false);
    const job = await banco.criarJob({ mediaFiles: [nome], status: 'completed' });
    const outro = await banco.criarJob({ mediaFiles: [nome], status: 'queued' });
    await apagarDoEnvio(job);
    expect(await fs.readFile(arquivo, 'utf8')).toBe('temporário');
    await banco.sql`update jobs set status = 'cancelled' where id = ${outro.id}`;
    await apagarDoEnvio(job);
    await expect(fs.stat(arquivo)).rejects.toMatchObject({ code: 'ENOENT' });
  } finally {
    await fs.rm(arquivo, { force: true });
  }
});
