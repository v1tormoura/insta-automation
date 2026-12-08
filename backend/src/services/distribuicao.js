'use strict';

/**
 * Para que contas vai cada mídia de um envio — a "Distribuição entre as
 * contas" do Nexora antigo (packages/shared/planner.ts: distribute).
 *
 * O envio continua por rodadas: na rodada r, cada conta publica as suas
 * próximas `porRodada` mídias (a k-ésima mídia DELA). Com "todas", é o de
 * sempre (cada mídia em todas as contas); com rodízio/blocos/dividir, cada
 * conta tem a própria fila e todas andam juntas — como no antigo, onde cada
 * conta publicava a sua 1ª no início e a próxima depois do intervalo.
 */

const MODOS = ['todas', 'rodizio', 'blocos', 'dividir', 'personalizada', 'deslocado'];

function normalizarModo(v) {
  const m = String(v || '').trim();
  return MODOS.includes(m) ? m : 'todas';
}

/** As contas de cada mídia (na ordem das mídias). */
function distribuir(qtdMidias, contas, modo) {
  const n = contas.length;
  const q = Math.max(0, Math.floor(qtdMidias) || 0);
  if (!n) return Array.from({ length: q }, () => []);
  return Array.from({ length: q }, (_, i) => {
    if (modo === 'rodizio') return [contas[i % n]];
    // Teste: a conta j fica com a mídia j mod (nº de mídias); cada conta recebe uma só.
    if (modo === 'dividir') return contas.filter((_, j) => j % q === i);
    if (modo === 'blocos') return [contas[Math.min(n - 1, Math.floor((i * n) / q))]];
    return [...contas];
  });
}

/**
 * A lista de contas por mídia que vai para o job, alinhada às mídias JÁ
 * ordenadas. `personalizadas` (só no modo personalizada) vem alinhado à ordem
 * em que a tela mandou as mídias; `indiceOriginal(i)` diz, para a i-ésima
 * mídia ordenada, qual era a posição dela na tela.
 * @returns {string[][]|null} null = todas recebem todas
 */
function contasPorMidiaDoEnvio({ modo, qtdMidias, contas, personalizadas, indiceOriginal = i => i }) {
  if (modo === 'todas' || modo === 'deslocado') return null;
  if (modo === 'personalizada') {
    const validas = new Set(contas.map(String));
    const lista = Array.isArray(personalizadas) ? personalizadas : [];
    return Array.from({ length: qtdMidias }, (_, i) => {
      const daTela = lista[indiceOriginal(i)];
      // Mídia sem escolha vai para todas (como no antigo: "post sem entrada vai para todas").
      if (!Array.isArray(daTela)) return [...contas];
      // Na ordem das contas do envio (o intervalo entre contas segue essa ordem).
      const escolhidas = new Set(daTela.map(String).filter(id => validas.has(id)));
      return contas.filter(id => escolhidas.has(String(id)));
    });
  }
  return distribuir(qtdMidias, contas, modo);
}

/** As mídias de cada conta, na ordem do envio. */
function filaPorConta(midias, contasPorMidia) {
  const porConta = new Map();
  midias.forEach((m, i) => {
    for (const id of contasPorMidia[i] || []) {
      const k = String(id);
      if (!porConta.has(k)) porConta.set(k, []);
      porConta.get(k).push(m);
    }
  });
  return porConta;
}

/** Quantas rodadas o envio tem. */
function totalDeRodadas({ midias, contasPorMidia, porRodada = 1 }) {
  const n = Math.max(1, Math.floor(porRodada) || 1);
  if (!Array.isArray(contasPorMidia)) return Math.ceil((midias?.length || 0) / n);
  let maior = 0;
  for (const lista of filaPorConta(midias || [], contasPorMidia).values()) maior = Math.max(maior, lista.length);
  return Math.ceil(maior / n);
}

/** Publicações (mídia × conta) do envio. */
function totalDePublicacoes({ midias, contas, contasPorMidia }) {
  if (!Array.isArray(contasPorMidia)) return (midias?.length || 0) * (contas?.length || 0);
  return contasPorMidia.reduce((t, l) => t + (l?.length || 0), 0);
}

module.exports = { MODOS, normalizarModo, distribuir, contasPorMidiaDoEnvio, filaPorConta, totalDeRodadas, totalDePublicacoes };
