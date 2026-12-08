import { describe, expect, test } from 'vitest';
import { agruparLinhas, categoriaDe, filtrar, proximoAviso, resumoDeContas } from './notificacoesAgrupadas';

const pub = (u, min, extra = {}) => ({
  id: `p-${u}-${min}`, eventType: 'postPublicado', tema: 'success', titulo: 'Publicado ✅',
  mensagem: `@${u} publicou um Reel.`, username: u, metadados: { contentType: 'Reel' },
  criadaEm: new Date(Date.UTC(2026, 11, 8, 20, min)).toISOString(), ...extra,
});

describe('aviso na tela', () => {
  test('várias publicações juntas viram um aviso só, com a contagem', () => {
    const a = proximoAviso(null, [pub('ana', 1), pub('bia', 2), pub('cris', 3)], 1000);
    expect(a).toMatchObject({ id: 'lote-publicado', titulo: 'Publicado em 3 contas ✅', lote: true });
    expect(a.mensagem).toBe('@cris, @bia e mais 1 publicaram (Reel).');
  });

  test('o aviso cresce enquanto chegam mais (sem fila atrasada)', () => {
    const a = proximoAviso(null, [pub('ana', 1)], 1000);
    expect(a.titulo).toBe('Publicado ✅');
    const b = proximoAviso(a, [pub('bia', 2)], 5000);
    expect(b.titulo).toBe('Publicado em 2 contas ✅');
    const c = proximoAviso(b, [pub('cris', 3), pub('bia', 3)], 9000);
    expect(c.titulo).toBe('Publicado em 3 contas ✅');
    expect(c.versao).toBe(9000);
  });

  test('depois de 90 s sem publicação, um novo lote começa', () => {
    const a = proximoAviso(null, [pub('ana', 1), pub('bia', 1)], 1000);
    const b = proximoAviso(a, [pub('cris', 5)], 1000 + 91_000);
    expect(b.titulo).toBe('Publicado ✅');
  });

  test('marco de views ou alerta passa na frente de "publicado"', () => {
    const marco = { id: 'm1', eventType: 'milestone', metricType: 'contaViews', titulo: '🔥 @ana bateu 10.000', criadaEm: pub('x', 0).criadaEm };
    expect(proximoAviso(null, [pub('ana', 1), marco], 1).id).toBe('m1');
  });
});

describe('sino', () => {
  test('categorias', () => {
    expect(categoriaDe(pub('a', 1))).toBe('publicacoes');
    expect(categoriaDe({ eventType: 'milestone', metricType: 'storyViews' })).toBe('views');
    expect(categoriaDe({ eventType: 'contaCaiu' })).toBe('alertas');
    expect(categoriaDe({ eventType: 'novoCadastro' })).toBe('outras');
  });

  test('filtros', () => {
    const itens = [pub('a', 1), { ...pub('b', 2), lidaEm: 'x' }, { id: 'c', eventType: 'contaCaiu', criadaEm: pub('c', 3).criadaEm }];
    expect(filtrar(itens, 'naoLidas').map(i => i.id)).toEqual(['p-a-1', 'c']);
    expect(filtrar(itens, 'alertas').map(i => i.id)).toEqual(['c']);
  });

  test('publicações seguidas viram uma linha de grupo; o resto passa como está', () => {
    const itens = [pub('a', 10), pub('b', 9, { lidaEm: 'x' }), pub('c', 8), { id: 'alerta', eventType: 'contaCaiu', criadaEm: pub('z', 7).criadaEm }, pub('d', 6)];
    const linhas = agruparLinhas(itens);
    expect(linhas).toHaveLength(3);
    expect(linhas[0]).toMatchObject({ grupo: true, naoLidas: 2 });
    expect(linhas[0].itens.map(i => i.username)).toEqual(['a', 'b', 'c']);
    expect(linhas[1].item.id).toBe('alerta');
    expect(linhas[2].grupo).toBe(false);
    expect(resumoDeContas(linhas[0].itens).texto).toBe('@a, @b e mais 1');
  });
});
