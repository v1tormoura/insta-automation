// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Badge from './Badge';

afterEach(cleanup);

describe('Badge', () => {
  test('neutral (padrão) não escreve data-tone', () => {
    render(<Badge>Rascunho</Badge>);
    expect(screen.getByText('Rascunho')).not.toHaveAttribute('data-tone');
  });

  test('tone reconhecido vira data-tone', () => {
    render(<Badge tone="success">Ativa</Badge>);
    expect(screen.getByText('Ativa')).toHaveAttribute('data-tone', 'success');
  });

  test('tone desconhecido cai pra neutral em vez de vazar pro CSS', () => {
    render(<Badge tone="roxo-neon">x</Badge>);
    expect(screen.getByText('x')).not.toHaveAttribute('data-tone');
  });

  test('dot mostra a bolinha; sem dot, não mostra', () => {
    const { rerender, container } = render(<Badge tone="info" dot>Processando</Badge>);
    expect(container.querySelector('.mf-badge__dot')).toBeInTheDocument();
    rerender(<Badge tone="info">Processando</Badge>);
    expect(container.querySelector('.mf-badge__dot')).not.toBeInTheDocument();
  });
});
