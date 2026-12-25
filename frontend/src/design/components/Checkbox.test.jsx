// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Checkbox from './Checkbox';

afterEach(cleanup);

describe('Checkbox', () => {
  test('sem label, renderiza só o input', () => {
    render(<Checkbox checked={false} onChange={() => {}} />);
    expect(screen.getByRole('checkbox')).toBeInTheDocument();
  });

  test('com label, o texto fica clicável (dentro do <label>) e identifica o campo', () => {
    render(<Checkbox checked={false} onChange={() => {}} label="Selecionar todas" />);
    expect(screen.getByRole('checkbox', { name: 'Selecionar todas' })).toBeInTheDocument();
  });

  test('clicar chama onChange com o inverso do estado atual', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="x" />);
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).toHaveBeenCalledWith(true);
  });

  test('disabled impede o clique', async () => {
    const onChange = vi.fn();
    render(<Checkbox checked={false} onChange={onChange} label="x" disabled />);
    await userEvent.click(screen.getByRole('checkbox'));
    expect(onChange).not.toHaveBeenCalled();
  });
});
