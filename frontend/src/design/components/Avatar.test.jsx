// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import Avatar from './Avatar';

afterEach(cleanup);

describe('Avatar', () => {
  test('sem src, mostra as iniciais (até duas, maiúsculas)', () => {
    render(<Avatar name="fulana silva" />);
    expect(screen.getByText('FS')).toBeInTheDocument();
  });

  test('sem nome nenhum, mostra "?"', () => {
    render(<Avatar />);
    expect(screen.getByText('?')).toBeInTheDocument();
  });

  test('com src, mostra a imagem em vez das iniciais', () => {
    /* alt="" de propósito (decorativa — quem usa o Avatar já mostra o nome
       como texto ao lado), então o papel ARIA é "presentation", não "img":
       busca pelo elemento direto, não por role. */
    const { container } = render(<Avatar src="https://cdn/x.jpg" name="Fulana" />);
    expect(container.querySelector('img')).toHaveAttribute('src', 'https://cdn/x.jpg');
    expect(screen.queryByText('F')).not.toBeInTheDocument();
  });

  test('imagem que falha ao carregar cai pras iniciais', () => {
    const { container } = render(<Avatar src="https://cdn/quebrada.jpg" name="Fulana" />);
    fireEvent.error(container.querySelector('img'));
    expect(screen.getByText('F')).toBeInTheDocument();
  });
});
