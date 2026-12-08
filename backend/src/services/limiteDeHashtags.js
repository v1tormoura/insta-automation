'use strict';

/**
 * O Instagram aceita no máximo 5 hashtags por post (desde dez/2025; antes,
 * 30). Acima disso, a legenda pode ser descartada INTEIRA na publicação pela
 * API — o post sai sem legenda e sem erro. Por isso as hashtags depois da 5ª
 * saem antes de publicar, e o post avisa quantas.
 *
 * LIMITE_DE_HASHTAGS no .env muda o teto (0 = sem corte).
 */

const HASHTAG = /#[\p{L}\p{N}_]+/gu;

function limite() {
  const v = process.env.LIMITE_DE_HASHTAGS;
  if (v === undefined || v === '') return 5;
  const n = Math.floor(Number(v));
  return Number.isFinite(n) && n >= 0 ? n : 5;
}

/** @returns {{ legenda: string, total: number, cortadas: number }} */
function limitarHashtags(texto, teto = limite()) {
  const original = String(texto == null ? '' : texto);
  const total = (original.match(HASHTAG) || []).length;
  if (!teto || total <= teto) return { legenda: original, total, cortadas: 0 };
  let vistas = 0;
  const legenda = original
    .replace(HASHTAG, h => (++vistas <= teto ? h : ''))
    .replace(/[ \t]{2,}/g, ' ')        // espaço que sobrou entre as que saíram
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { legenda, total, cortadas: total - teto };
}

module.exports = { limitarHashtags, limite };
