import { expect, test } from 'vitest';
import { momentoDe, paraCampoLocal } from './momento';

const agora = new Date(2027, 0, 2, 23, 30);

test('fala a data como gente', () => {
  expect(momentoDe(null)).toBe('agora');
  expect(momentoDe(new Date(2027, 0, 2, 23, 45), agora)).toBe('hoje às 23:45');
  expect(momentoDe(new Date(2027, 0, 3, 0, 10), agora)).toBe('amanhã às 00:10');
  expect(momentoDe(new Date(2027, 0, 8, 12, 0), agora)).toBe('sex, 08/01 às 12:00');
});

test('o campo de data recebe a hora local', () => expect(paraCampoLocal(new Date(2027, 0, 3, 9, 5))).toBe('2027-01-03T09:05'));
