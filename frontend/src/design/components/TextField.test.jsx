// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import TextField from './TextField';

/* Ver o comentário em Button.test.jsx: sem isto, os renders deste arquivo
   se acumulam no mesmo DOM entre um teste e outro. */
afterEach(cleanup);

describe('TextField', () => {
  test('liga o rótulo ao campo (htmlFor/id) e aceita digitação', async () => {
    const onChange = vi.fn();
    render(<TextField label="Nome do App" value="" onChange={onChange} />);
    const campo = screen.getByLabelText('Nome do App');
    expect(campo).toHaveClass('inp');
    await userEvent.type(campo, 'G');
    expect(onChange).toHaveBeenCalled();
  });

  test('mostra a dica quando não há erro', () => {
    render(<TextField label="Config ID" hint="Copie da tela da Meta" value="" onChange={() => {}} />);
    expect(screen.getByText('Copie da tela da Meta')).toBeInTheDocument();
  });

  test('com erro, mostra o erro no lugar da dica e marca aria-invalid', () => {
    render(<TextField label="Config ID" hint="Copie da tela da Meta" error="Obrigatório" value="" onChange={() => {}} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Obrigatório');
    expect(screen.queryByText('Copie da tela da Meta')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Config ID')).toHaveAttribute('aria-invalid', 'true');
  });

  test('multiline renderiza um textarea, não um input', () => {
    render(<TextField label="URL de login completa" multiline value="" onChange={() => {}} />);
    expect(screen.getByLabelText('URL de login completa').tagName).toBe('TEXTAREA');
  });

  test('required mostra o asterisco', () => {
    render(<TextField label="Nome" required value="" onChange={() => {}} />);
    expect(screen.getByText('*')).toBeInTheDocument();
  });
});
