'use strict';

const { podePublicar, tetoDeHoje, dentroDaJanela, proximaAbertura, SEM_TETO } = require('../src/services/ritmoDaConta');

describe('sem limites internos de ritmo', () => {
  test('ignora um teto antigo gravado na conta e quantidade diária já publicada', () => {
    const conta = { id: 'a', postsToday: 50_000, dailyPostLimit: 1 };
    expect(tetoDeHoje(conta)).toBe(SEM_TETO);
    expect(podePublicar(conta)).toEqual({ pode: true, motivo: '', ate: null });
  });

  test('não limita por janela de horário', () => {
    for (const hora of [0, 3, 8, 12, 22, 23]) {
      expect(dentroDaJanela({ id: 'a' }, new Date(2026, 5, 15, hora))).toBe(true);
    }
  });

  test('o argumento de janela legado não reativa limite', () => {
    expect(dentroDaJanela({ id: 'a' }, new Date(2026, 5, 15, 3), { inicio: 8, fim: 22 })).toBe(true);
  });

  test('proximaAbertura permanece compatível para clientes antigos', () => {
    const agora = new Date('2026-06-15T10:00:00Z');
    expect(proximaAbertura({}, agora).getTime()).toBe(agora.getTime() + 60_000);
  });

  test('o worker ainda verifica a cota oficial da Meta por separado', () => {
    const fs = require('fs');
    const path = require('path');
    const fonte = fs.readFileSync(path.resolve(__dirname, '../src/worker.js'), 'utf8');
    expect(fonte).toContain('cotaDaApi.consultar(conta)');
    expect(fonte).toContain('cotaDaApi.ehErroDeCota(err)');
  });
});
