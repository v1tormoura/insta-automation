// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import Card from './Card';

afterEach(cleanup);

describe('Card', () => {
  test('renderiza como div com a classe mf-card', () => {
    render(<Card>conteúdo</Card>);
    expect(screen.getByText('conteúdo')).toHaveClass('mf-card');
  });

  test('hover adiciona mf-card--hover; sem a prop, não adiciona', () => {
    const { rerender } = render(<Card hover>a</Card>);
    expect(screen.getByText('a')).toHaveClass('mf-card--hover');
    rerender(<Card>a</Card>);
    expect(screen.getByText('a')).not.toHaveClass('mf-card--hover');
  });

  test('as troca a tag (ex.: button, pra cartão clicável)', () => {
    render(<Card as="button" hover>clicável</Card>);
    expect(screen.getByRole('button', { name: 'clicável' })).toHaveClass('mf-card', 'mf-card--hover');
  });

  test('Card.Body aplica mf-card__body', () => {
    render(<Card><Card.Body>corpo</Card.Body></Card>);
    expect(screen.getByText('corpo')).toHaveClass('mf-card__body');
  });
});
