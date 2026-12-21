// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Switch from './Switch';

/* Ver o comentário em Button.test.jsx: sem isto, os renders deste arquivo
   se acumulam no mesmo DOM entre um teste e outro. */
afterEach(cleanup);

describe('Switch', () => {
  test('role switch, aria-checked reflete o estado e o clique chama onChange com o inverso', async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="Intervalo entre posts" />);
    const interruptor = screen.getByRole('switch', { name: 'Intervalo entre posts' });
    expect(interruptor).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(interruptor);
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('ligado marca aria-checked e o atributo data-on, pro CSS mover a bolinha', () => {
    render(<Switch checked onChange={() => {}} label="x" />);
    const interruptor = screen.getByRole('switch');
    expect(interruptor).toHaveAttribute('aria-checked', 'true');
    expect(interruptor).toHaveAttribute('data-on');
  });

  test('funciona pelo teclado (Enter/Espaço) por ser um <button> de verdade', async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="x" />);
    screen.getByRole('switch').focus();
    await userEvent.keyboard('{Enter}');
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('disabled não dispara onChange', async () => {
    const onChange = vi.fn();
    render(<Switch checked={false} onChange={onChange} label="x" disabled />);
    await userEvent.click(screen.getByRole('switch'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
