import { beforeEach, describe, expect, test, vi } from 'vitest';
import { SEM_GRUPO, TODAS, carregarContas, contasDoGrupo, gruposDaSelecao, porGrupo, resumoDoDia } from './gruposDeContas';
import api from './api';

vi.mock('./api', () => ({ default: { get: vi.fn() } }));

const loja = { id: 'g1', nome: 'Loja', cor: 'rosa' };
const curso = { id: 'g2', nome: 'Curso', cor: 'azul' };
const conta = (id, extra = {}) => ({ id, username: id, hasApiToken: true, healthStatus: 'ativa', hoje: { publicadas: 0, ultima: null, naFila: 0 }, ...extra });
const contas = [
  conta('a', { grupoId: 'g1', hoje: { publicadas: 2, ultima: new Date(), naFila: 0 } }),
  conta('b', { grupoId: 'g1', hoje: { publicadas: 0, ultima: null, naFila: 1 } }),
  conta('c', { grupoId: 'g1' }),
  conta('d', { grupoId: 'g2', healthStatus: 'token_invalido' }),
  conta('e', { grupoId: null }),
];
const ids = lista => lista.map(c => c.id);

describe('grupos', () => {
  test('a aba mostra só as contas dela', () => {
    expect([TODAS, 'g1', SEM_GRUPO].map(g => ids(contasDoGrupo(contas, g)).join(''))).toEqual(['abcde', 'abc', 'e']);
  });

  test('as seções seguem a ordem dos grupos, sem as vazias, e "Sem grupo" por último', () => {
    expect(porGrupo(contas, [curso, loja]).map(g => [g.nome, ids(g.contas).join('')])).toEqual([['Curso', 'd'], ['Loja', 'abc'], ['Sem grupo', 'e']]);
    expect(porGrupo([contas[0]], [curso, loja])).toHaveLength(1);
  });

  test('a seleção misturada mostra os grupos; sem grupos criados não há mistura', () => {
    expect(gruposDaSelecao(['a', 'b'], contas, [curso, loja])).toHaveLength(1);
    expect(gruposDaSelecao(['a', 'e'], contas, [curso, loja]).map(g => g.nome)).toEqual(['Loja', 'Sem grupo']);
    expect(gruposDaSelecao(['a', 'e'], contas, [])).toEqual([]);
  });
});

test('o dia: para postar só entra quem não saiu, não está na fila e está conectado', () => {
  expect(resumoDoDia(contas)).toEqual({ total: 5, publicaram: 1, faltam: 4, naFila: 1, paraPostar: ['c', 'e'] });
});

describe('carregarContas', () => {
  beforeEach(() => { api.get.mockReset(); });

  test('junta todas as páginas', async () => {
    api.get.mockImplementation((_url, { params }) => Promise.resolve({
      data: { accounts: [conta(`p${params.page}`)], grupos: [loja], pagination: { pages: 2 } },
    }));
    expect(await carregarContas()).toEqual({ contas: [conta('p1'), conta('p2')], grupos: [loja] });
  });
});
