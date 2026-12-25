// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Progress from './Progress';

afterEach(cleanup);

describe('Progress', () => {
  test('com value, publica aria-valuenow e não fica indeterminada', () => {
    render(<Progress value={40} label="Enviando" />);
    const barra = screen.getByRole('progressbar', { name: 'Enviando' });
    expect(barra).toHaveAttribute('aria-valuenow', '40');
    expect(barra).toHaveAttribute('aria-valuemax', '100');
    expect(barra).not.toHaveAttribute('data-indeterminada');
  });

  test('sem value, fica indeterminada e sem aria-valuenow', () => {
    render(<Progress label="Processando" />);
    const barra = screen.getByRole('progressbar', { name: 'Processando' });
    expect(barra).toHaveAttribute('data-indeterminada');
    expect(barra).not.toHaveAttribute('aria-valuenow');
  });

  test('value acima do max não estoura 100%', () => {
    const { container } = render(<Progress value={500} max={100} label="x" />);
    expect(container.querySelector('.mf-progress__barra')).toHaveStyle({ width: '100%' });
  });
});
