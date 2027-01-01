import { describe, expect, test } from 'vitest';
import { mudaPorConta, previaDaLegenda } from './previaDeLegenda';
import { soContasQueExistem, soPreferencias } from './rascunhoDoPostar';

describe('prévia da legenda', () => {
  const agora = new Date(2027, 0, 5, 9, 7);

  test('troca opções e variáveis como o servidor', () => {
    expect(previaDaLegenda('{Oi|Oi}, @{username} · {nome} · {data} {hora}', { username: 'ana', name: 'Ana Lima' }, agora)).toBe('Oi, @ana · Ana Lima · 05/01/2027 09:07');
    expect(previaDaLegenda('{nome}', { username: 'ana' }, agora)).toBe('@ana');
    expect(previaDaLegenda('sem nada {solto}', { username: 'ana' })).toBe('sem nada {solto}');
  });

  test('só mostra a prévia quando algo muda', () => {
    expect(['{a|b}', 'oi {username}', 'oi', '{solto}', ''].map(mudaPorConta)).toEqual([true, true, false, false, false]);
  });
});

describe('o rascunho depois do envio', () => {
  test('o que era do envio sai, as preferências ficam', () => {
    expect(soPreferencias({
      caption: 'x', selectedAccounts: ['1'], nomeDoEnvio: 'n', capasPorConta: {}, capaPorPerfil: true, loopInfinito: true,
      legendaAleatoria: { ativa: true, categoria: 'Promo' }, intervaloLigado: true, intervalMins: 45, distribuicao: 'rodizio', intervaloEntreContas: 5,
    })).toEqual({ legendaAleatoria: { ativa: false, categoria: 'Promo' }, intervaloLigado: true, intervalMins: 45, distribuicao: 'rodizio', intervaloEntreContas: 5 });
    expect(soPreferencias(null)).toEqual({});
  });

  test('conta que não existe mais sai da seleção; sem mudança, devolve a mesma lista', () => {
    const ids = ['1', '2'];
    expect(soContasQueExistem(ids, [{ id: 1 }])).toEqual(['1']);
    expect(soContasQueExistem(ids, [{ id: '1' }, { id: '2' }])).toBe(ids);
  });
});
