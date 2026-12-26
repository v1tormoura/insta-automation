// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Drawer from './Drawer';

afterEach(cleanup);

/* A mecânica de foco (container, data-autofoco, devolver o foco ao fechar)
   é a mesma de Dialog e já tem cobertura própria em Dialog.test.jsx — aqui
   só o que é específico do Drawer: abrir/fechar e o lado. */
describe('Drawer', () => {
  test('fechado não renderiza nada', () => {
    render(<Drawer open={false} onClose={() => {}}>conteúdo</Drawer>);
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument();
  });

  test('aberto, mostra título e conteúdo; lado direito por padrão', () => {
    render(<Drawer open onClose={() => {}} title="Filtros">corpo aqui</Drawer>);
    const caixa = screen.getByRole('dialog', { name: 'Filtros' });
    expect(caixa).toBeInTheDocument();
    expect(caixa).toHaveAttribute('data-lado', 'right');
    expect(screen.getByText('corpo aqui')).toBeInTheDocument();
  });

  test('side="left" marca o lado', () => {
    render(<Drawer open onClose={() => {}} title="x" side="left">y</Drawer>);
    expect(screen.getByRole('dialog')).toHaveAttribute('data-lado', 'left');
  });

  test('Esc e o X chamam onClose', async () => {
    const onClose = vi.fn();
    render(<Drawer open onClose={onClose} title="x">y</Drawer>);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  test('clicar no fundo chama onClose; clicar dentro, não', () => {
    const onClose = vi.fn();
    render(<Drawer open onClose={onClose} title="x">y</Drawer>);
    fireEvent.mouseDown(screen.getByText('y'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
