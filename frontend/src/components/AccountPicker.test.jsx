// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import AccountPicker from './AccountPicker';

afterEach(cleanup);

const grupos = [{ id: 'g1', nome: 'Loja', cor: 'rosa' }, { id: 'g2', nome: 'Curso', cor: 'azul' }];
const conta = (id, grupoId, publicadas = 0) => ({
  id, username: id, grupoId, hasApiToken: true, healthStatus: 'ativa',
  hoje: { publicadas, ultima: publicadas ? new Date(2027, 0, 1, 14, 32) : null, naFila: 0 },
});
const accounts = [conta('ana', 'g1', 1), conta('bia', 'g1'), conta('caio', 'g2')];

function montar(selected = []) {
  const onChange = vi.fn();
  render(<AccountPicker accounts={accounts} grupos={grupos} selected={selected} onChange={onChange} />);
  return onChange;
}
const naTela = () => screen.queryAllByText(/^@(ana|bia|caio)$/).map(e => e.textContent);

describe('seletor de contas', () => {
  test('o grupo filtra, e "Selecionar" pega só as contas dele', () => {
    const onChange = montar();
    fireEvent.click(screen.getByRole('button', { name: /^Loja/ }));
    expect(naTela()).toEqual(['@ana', '@bia']);
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar 2' }));
    expect(onChange).toHaveBeenCalledWith(['ana', 'bia']);
  });

  test('"Faltam hoje" esconde quem já publicou', () => {
    montar();
    expect(screen.getByText('hoje 14:32')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Faltam hoje' }));
    expect(naTela()).toEqual(['@bia', '@caio']);
  });

  test('avisa a mistura de grupos e quem já publicou, e tira com um toque', () => {
    const onChange = montar(['ana', 'caio']);
    expect(screen.getByText(/Contas de 2 grupos/)).toBeTruthy();
    expect(screen.getByText(/1 escolhida já publicou hoje: @ana 14:32/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar' }));
    expect(onChange).toHaveBeenCalledWith(['caio']);
  });

  test('conta escolhida que o filtro escondeu continua à vista no aviso', () => {
    montar(['bia']);
    fireEvent.click(screen.getByRole('button', { name: /^Curso/ }));
    expect(screen.getByText(/fora deste filtro: @bia/)).toBeTruthy();
  });
});
