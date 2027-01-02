'use strict';

/**
 * Confere as mídias ao criar o envio. Um vídeo curto demais ou corrompido só
 * aparecia como erro na hora de publicar — às vezes dias depois, com a pessoa
 * longe do painel.
 */

const fs = require('fs');
const path = require('path');
const { emParalelo } = require('../utils/emParalelo');
const { isVideo, probeVideo } = require('./videoProcessor');

const UPLOADS = path.resolve(__dirname, '../../uploads');
/* Duração aceita pela API da Meta, em segundos. */
const DURACAO = { reel: [3, 15 * 60, 'O Reel'], story: [3, 60, 'O Story'] };
const FOLGA_S = 0.1; // o contêiner arredonda: um vídeo de 60 s costuma medir 60,03

const segundos = s => `${s.toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s`;
const tempo = s => (s >= 120 ? `${Math.round(s / 60)} min` : segundos(s));

/** O motivo de a Meta ir recusar este arquivo, ou null. */
async function problemaDe(nome, postType) {
  const arquivo = path.join(UPLOADS, nome);
  if (!fs.existsSync(arquivo)) return 'o arquivo não está mais no servidor';
  const dados = await probeVideo(arquivo).catch(() => null);
  const imagem = dados?.streams?.find(s => s.codec_type === 'video');
  if (!imagem?.width) return 'arquivo corrompido ou em formato não suportado';
  if (!isVideo(nome)) return null;
  const s = Number(dados.format?.duration) || 0;
  const [minimo, maximo, quem] = DURACAO[postType === 'story' ? 'story' : 'reel'];
  if (s < minimo - FOLGA_S) return `vídeo de ${segundos(s)}. ${quem} precisa de pelo menos ${segundos(minimo)}`;
  if (s > maximo + FOLGA_S) return `vídeo de ${tempo(s)}. ${quem} aceita até ${tempo(maximo)}`;
  return null;
}

/** @returns {Promise<{posicao: number, motivo: string}[]>} só as que têm problema; `posicao` é a da tela */
async function conferirMidias(midias, postType) {
  const problemas = [];
  await emParalelo(midias, 4, async m => {
    const motivo = await problemaDe(m.filename, postType);
    if (motivo) problemas.push({ posicao: m._naTela, motivo });
  });
  return problemas.sort((a, b) => a.posicao - b.posicao);
}

module.exports = { conferirMidias };
