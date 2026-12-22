// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Tooltip from './Tooltip';

/* jsdom não implementa ResizeObserver — o Popper por trás do Tooltip usa
   pra medir o conteúdo e reposicionar o balão. */
if (typeof ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
}

afterEach(cleanup);

describe('Tooltip', () => {
  test('sem content, renderiza só os filhos (sem Provider/Portal em volta)', () => {
    render(<Tooltip><button type="button">Editar</button></Tooltip>);
    expect(screen.getByRole('button', { name: 'Editar' })).toBeInTheDocument();
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument();
  });

  test('passar o mouse mostra o conteúdo', async () => {
    const usuario = userEvent.setup();
    render(
      <Tooltip content="Remove a conta" delayDuration={0}>
        <button type="button">Apagar</button>
      </Tooltip>,
    );
    await usuario.hover(screen.getByRole('button', { name: 'Apagar' }));
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Remove a conta');
  });

  test('o gatilho é o próprio filho (asChild) — sem um <button> extra por cima', () => {
    render(<Tooltip content="x" delayDuration={0}><button type="button">Só eu</button></Tooltip>);
    // Um só <button> no documento: asChild não envolveu o filho num segundo.
    expect(screen.getAllByRole('button')).toHaveLength(1);
  });
});
