// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import DropdownMenu from './DropdownMenu';

/* Mesmo motivo do Select.test.jsx: jsdom não implementa Pointer Events. */
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}

afterEach(cleanup);

describe('DropdownMenu', () => {
  test('abre no clique do gatilho e mostra os itens', async () => {
    render(
      <DropdownMenu
        trigger={<button type="button">⋮</button>}
        items={[{ label: 'Editar', onSelect: () => {} }, { label: 'Apagar', onSelect: () => {}, danger: true }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: '⋮' }));
    expect(await screen.findByRole('menuitem', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Apagar' })).toHaveClass('mf-menu__item--perigo');
  });

  test('escolher um item chama o onSelect dele, só dele', async () => {
    const aoEditar = vi.fn();
    const aoApagar = vi.fn();
    render(
      <DropdownMenu
        trigger={<button type="button">⋮</button>}
        items={[{ label: 'Editar', onSelect: aoEditar }, { label: 'Apagar', onSelect: aoApagar }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: '⋮' }));
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Editar' }));
    expect(aoEditar).toHaveBeenCalledTimes(1);
    expect(aoApagar).not.toHaveBeenCalled();
  });

  test('separator vira uma linha divisória, não um item clicável', async () => {
    render(
      <DropdownMenu
        trigger={<button type="button">⋮</button>}
        items={[{ label: 'Editar', onSelect: () => {} }, { separator: true }, { label: 'Apagar', onSelect: () => {} }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: '⋮' }));
    await screen.findByRole('menuitem', { name: 'Editar' });
    expect(screen.getAllByRole('menuitem')).toHaveLength(2);
  });

  test('item disabled não dispara onSelect', async () => {
    const aoSelecionar = vi.fn();
    render(
      <DropdownMenu
        trigger={<button type="button">⋮</button>}
        items={[{ label: 'Indisponível', onSelect: aoSelecionar, disabled: true }]}
      />,
    );
    await userEvent.click(screen.getByRole('button', { name: '⋮' }));
    const item = await screen.findByRole('menuitem', { name: 'Indisponível' });
    expect(item).toHaveAttribute('data-disabled');
    await userEvent.click(item);
    expect(aoSelecionar).not.toHaveBeenCalled();
  });
});
