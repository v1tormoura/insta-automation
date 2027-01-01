import { describe, expect, test } from 'vitest';
import { atalhosDeHorario, contasDeCadaMidia, distribuir, plano, rotuloDeMinutos, semearPersonalizada, separarMinutos } from './planoDeEnvio';

const itens = ['m1', 'm2', 'm3', 'm4', 'm5'].map(key => ({ key }));

describe('distribuição (igual ao servidor)', () => {
  test('modos automáticos', () => {
    expect(distribuir(5, ['A', 'B'], 'rodizio')).toEqual([['A'], ['B'], ['A'], ['B'], ['A']]);
    expect(distribuir(4, ['A', 'B'], 'blocos')).toEqual([['A'], ['A'], ['B'], ['B']]);
    expect(distribuir(2, ['A', 'B', 'C', 'D'], 'dividir')).toEqual([['A', 'C'], ['B', 'D']]);
  });

  test('personalizada pela chave da mídia; sem escolha = todas', () => {
    const pers = { ...semearPersonalizada(itens, ['A', 'B'], 'rodizio'), m2: [] };
    delete pers.m5;
    expect(contasDeCadaMidia(itens, ['A', 'B'], 'personalizada', pers)).toEqual([['A'], [], ['A'], ['B'], ['A', 'B']]);
  });

  test('fila deslocada: todas recebem todas', () => {
    expect(contasDeCadaMidia(itens.slice(0, 2), ['A', 'B'], 'deslocado')).toEqual([['A', 'B'], ['A', 'B']]);
  });
});

describe('o plano', () => {
  test('rodízio: rodadas pela fila mais longa, publicações e fim', () => {
    const cpm = distribuir(5, ['A', 'B'], 'rodizio');
    const p = plano({ midias: 5, contas: ['A', 'B'], contasPorMidia: cpm, intervaloMin: 30, entreContasMin: 5, inicio: new Date(0), agora: 0 });
    // As duas filas têm publicações nas duas primeiras rodadas; na última só A.
    expect(p).toMatchObject({ publicacoes: 5, rodadas: 3, duracaoMin: 60 });
    expect(p.terminaEm.getTime()).toBe(60 * 60_000);
  });

  test('conta o minuto entre posts da mesma conta e agenda a próxima conta após a fila', () => {
    const cpm = distribuir(3, ['A', 'B'], 'todas');
    const p = plano({ midias: 3, contas: ['A', 'B'], contasPorMidia: cpm, porRodada: 2, intervaloMin: 10, entreContasMin: 5, inicio: new Date(0), agora: 0 });
    expect(p).toMatchObject({ publicacoes: 6, rodadas: 2, duracaoMin: 15 });
  });

  test('rodada mais longa que o intervalo: a seguinte começa 1 min depois dela', () => {
    const p = plano({ midias: 2, contas: ['A', 'B', 'C'], contasPorMidia: distribuir(2, ['A', 'B', 'C'], 'todas'), intervaloMin: 10, entreContasMin: 15, agora: 0 });
    expect(p.duracaoMin).toBe(61);
  });

  test('fila deslocada reflete a fatia final repetida pelo worker', () => {
    const cpm = distribuir(5, ['A', 'B'], 'todas');
    const p = plano({ midias: 5, contas: ['A', 'B'], contasPorMidia: cpm, porRodada: 2, intervaloMin: 10, entreContasMin: 5, filaDeslocada: true });
    expect(p).toMatchObject({ publicacoes: 12, rodadas: 3, duracaoMin: 26, picoPorContaEm24h: 6 });
  });

  test('pico por conta em 24 h e mídia sem conta', () => {
    const cpm = distribuir(1000, ['A'], 'todas');
    expect(plano({ midias: 1000, contas: ['A'], contasPorMidia: cpm, porRodada: 10, intervaloMin: 30 }).picoPorContaEm24h).toBe(481);
    expect(plano({ midias: 2, contas: ['A'], contasPorMidia: [['A'], []] }).semConta).toBe(1);
  });
});

test('rótulos e unidades', () => {
  expect(rotuloDeMinutos(45)).toBe('45 min');
  expect(rotuloDeMinutos(90)).toBe('1 h 30 min');
  expect(rotuloDeMinutos(1440 + 360)).toBe('1 dia e 6 h');
  expect(separarMinutos(120)).toEqual({ valor: 2, unidade: 'h' });
  expect(separarMinutos(2880)).toEqual({ valor: 2, unidade: 'd' });
  const at = atalhosDeHorario(new Date(2026, 11, 8, 20, 30));
  expect(at.map(([r]) => r)).toEqual(['Em 1 h', 'Hoje 21:00', 'Amanhã 09:00', 'Amanhã 12:00', 'Amanhã 18:00']);
});
