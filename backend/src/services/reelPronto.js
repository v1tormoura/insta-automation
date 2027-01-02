'use strict';

/**
 * O vídeo convertido para Reels, um só para todas as contas que recebem a
 * mesma mídia com a mesma marca. Converter por conta fazia um envio de 20
 * contas recodificar o mesmo vídeo 20 vezes, e a última sair muito depois da
 * hora marcada.
 *
 * O arquivo fica mais um tempo depois do último uso (as contas de um envio
 * saem espaçadas) e então é apagado. O original nunca é tocado.
 */

const fs = require('fs');
const { convertToReelFormat } = require('./videoProcessor');

const GUARDA_MS = 30 * 60_000;
const prontos = new Map(); // chave → { arquivo: Promise<string>, usos, timer }

function chaveDe(original, marca) {
  const { size, mtimeMs } = fs.statSync(original);
  return [original, size, mtimeMs, marca].join('|');
}

async function apagar(chave) {
  const item = prontos.get(chave);
  if (!item || item.usos) return;
  prontos.delete(chave);
  clearTimeout(item.timer);
  const arquivo = await item.arquivo.catch(() => null);
  if (arquivo) await fs.promises.rm(arquivo, { force: true });
}

/**
 * @param {string} original caminho absoluto
 * @param {string|null} marca o filtro já montado (marcaDagua.js)
 * @returns {Promise<{arquivo: string, soltar: () => void}>} `soltar` quando a Meta terminar de ler
 */
async function pegar(original, marca = null) {
  const chave = chaveDe(original, marca || '');
  let item = prontos.get(chave);
  if (item && !fs.existsSync(await item.arquivo.catch(() => ''))) {
    if (prontos.get(chave) === item) prontos.delete(chave);
    item = prontos.get(chave);
  }
  if (!item) {
    item = { usos: 0, arquivo: convertToReelFormat(original, { limparMetadados: true, quality: 'high', ...(marca ? { marcaDagua: marca } : {}) }) };
    prontos.set(chave, item);
  }
  item.usos++;
  clearTimeout(item.timer);
  const soltar = () => {
    item.usos--;
    if (item.usos) return;
    item.timer = setTimeout(() => apagar(chave).catch(() => {}), GUARDA_MS);
    item.timer.unref?.();
  };
  try {
    return { arquivo: await item.arquivo, soltar };
  } catch (err) {
    item.usos--;
    if (prontos.get(chave) === item) prontos.delete(chave);
    throw err;
  }
}

/** Apaga os que ninguém está usando (testes e encerramento). */
const esvaziar = () => Promise.all([...prontos.keys()].map(apagar));

module.exports = { pegar, esvaziar };
