// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Pagination from './Pagination';

afterEach(cleanup);

describe('Pagination', () => {
  test('mostra "Página X de Y"', () => {
    render(<Pagination page={2} totalPages={5} onPageChange={() => {}} />);
    expect(screen.getByText('Página 2 de 5')).toBeInTheDocument();
  });

  test('totalPages 0 (lista vazia) ainda mostra "de 1", não "de 0"', () => {
    render(<Pagination page={1} totalPages={0} onPageChange={() => {}} />);
    expect(screen.getByText('Página 1 de 1')).toBeInTheDocument();
  });

  test('na primeira página, "anterior" fica desabilitado; na última, "próxima"', () => {
    render(<Pagination page={1} totalPages={3} onPageChange={() => {}} />);
    expect(screen.getByRole('button', { name: 'Página anterior' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Próxima página' })).not.toBeDisabled();
  });

  test('clicar em "próxima" chama onPageChange com page + 1', async () => {
    const onPageChange = vi.fn();
    render(<Pagination page={2} totalPages={5} onPageChange={onPageChange} />);
    await userEvent.click(screen.getByRole('button', { name: 'Próxima página' }));
    expect(onPageChange).toHaveBeenCalledWith(3);
  });

  test('sem pageSizeOptions, não mostra o seletor de quantidade', () => {
    render(<Pagination page={1} totalPages={2} onPageChange={() => {}} />);
    expect(screen.queryByText('Mostrar')).not.toBeInTheDocument();
  });

  test('com pageSizeOptions, mostra o seletor com o valor atual', () => {
    render(<Pagination page={1} totalPages={2} onPageChange={() => {}} pageSize={20} pageSizeOptions={[10, 20, 50]} onPageSizeChange={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Itens por página' })).toHaveTextContent('20');
  });
});
