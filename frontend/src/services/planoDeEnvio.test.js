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
    expect(p).toMatchObject({ publicacoes: 5, rodadas: 3, duracaoMin: 2 * 30 + 5 });
    expect(p.terminaEm.getTime()).toBe(65 * 60_000);
  });

  test('pico por conta em 24 h e mídia sem conta', () => {
    const cpm = distribuir(100, ['A'], 'todas');
    expect(plano({ midias: 100, contas: ['A'], contasPorMidia: cpm, intervaloMin: 30 }).picoPorContaEm24h).toBe(49);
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
