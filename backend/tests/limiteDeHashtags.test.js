'use strict';

const { limitarHashtags } = require('../src/services/limiteDeHashtags');

test('até 5 hashtags: a legenda vai como está', () => {
  const t = 'Olha isso 🔥 #praia #verao #sol';
  expect(limitarHashtags(t, 5)).toEqual({ legenda: t, total: 3, cortadas: 0 });
});

test('mais de 5: ficam as 5 primeiras, o texto continua', () => {
  const r = limitarHashtags('Bom dia ☀️\n\n#a1 #b2 #c3 #d4 #e5 #f6 #g7 #ação\n🔗 Link na bio', 5);
  expect(r).toEqual({ legenda: 'Bom dia ☀️\n\n#a1 #b2 #c3 #d4 #e5\n🔗 Link na bio', total: 8, cortadas: 3 });
});

test('hashtag com acento e número conta; teto 0 desliga o corte', () => {
  const t = '#um #dois #três #quatro #cinco #seis2026';
  expect(limitarHashtags(t, 5).cortadas).toBe(1);
  expect(limitarHashtags(t, 0).legenda).toBe(t);
});
