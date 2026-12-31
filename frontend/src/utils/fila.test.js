import { describe, test, expect } from 'vitest';
import { agruparPorDia, agruparResultados, diaDe, frase, tituloDoEnvio } from './fila';

const quando = new Date(2026, 11, 29, 22, 46).toISOString();
const envio = campos => ({ nome: '', quando, midias: 3, formatos: ['reel'], ...campos });

describe('título do envio', () => {
  test('o nome que a pessoa deu fica como está', () => {
    expect(tituloDoEnvio(envio({ nome: 'Lançamento' }))).toEqual({ titulo: 'Lançamento', proprio: true });
  });

  test('o nome automático vira algo legível', () => {
    expect(tituloDoEnvio(envio({ nome: 'Post 29/12/2026, 22:46:49' })).titulo).toBe('3 Reels às 22:46');
    expect(tituloDoEnvio(envio({ midias: 1, formatos: ['story'] })).titulo).toBe('1 Story às 22:46');
    expect(tituloDoEnvio(envio({ formatos: ['reel', 'post'] })).titulo).toBe('3 mídias às 22:46');
  });
});

describe('dias', () => {
  const agora = new Date(2026, 11, 31, 0, 5);

  test('conta dias do calendário, não 24 horas', () => {
    expect(diaDe(new Date(2026, 11, 31, 0, 1), agora)).toBe('Hoje');
    expect(diaDe(new Date(2026, 11, 30, 23, 59), agora)).toBe('Ontem');
    expect(diaDe(new Date(2027, 0, 1, 9), agora)).toBe('Amanhã');
    expect(diaDe(new Date(2026, 11, 25), agora)).toBe('25 de dezembro');
    expect(diaDe(new Date(2025, 11, 25), agora)).toBe('25 de dezembro de 2025');
    expect(diaDe(null, agora)).toBe('Sem data');
  });

  test('agrupa sem mudar a ordem', () => {
    const lista = [31, 31, 30].map((d, id) => ({ id, quando: new Date(2026, 11, d, 12) }));
    expect(agruparPorDia(lista, agora).map(g => [g.dia, g.envios.map(e => e.id)])).toEqual([['Hoje', [0, 1]], ['Ontem', [2]]]);
  });
});

test('contas com o mesmo motivo ficam juntas, e as falhas vêm primeiro', () => {
  const grupos = agruparResultados([
    { username: 'ana', situacao: 'publicado', motivo: '' },
    { username: 'bia', situacao: 'erro', motivo: 'Token inválido' },
    { username: 'caio', situacao: 'erro', motivo: 'conta em uso' },
    { username: 'duda', situacao: 'erro', motivo: 'Token inválido' },
  ]);
  expect(grupos.map(g => [g.situacao, g.motivo, g.contas.map(c => c.username)])).toEqual([
    ['erro', 'Token inválido', ['bia', 'duda']], ['erro', 'conta em uso', ['caio']], ['publicado', '', ['ana']],
  ]);
});

test('frase começa com maiúscula', () => {
  expect(frase('publicado sem legenda')).toBe('Publicado sem legenda');
  expect(frase('')).toBe('');
});
