// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Button from './Button';

/* Vitest não expõe `afterEach` global por padrão (precisa de `test.globals`
   no config), e a limpeza automática da Testing Library depende exatamente
   disso — sem isto, cada `render()` deste arquivo empilha no mesmo DOM e o
   segundo teste encontra os elementos do primeiro junto. */
afterEach(cleanup);

describe('Button', () => {
  test('usa a variante secundária por padrão e dispara onClick', async () => {
    const aoClicar = vi.fn();
    render(<Button onClick={aoClicar}>Salvar</Button>);
    const botao = screen.getByRole('button', { name: 'Salvar' });
    expect(botao).toHaveClass('mf-btn', 'mf-btn--secondary');
    await userEvent.click(botao);
    expect(aoClicar).toHaveBeenCalledTimes(1);
  });

  test('variante inválida cai para secondary, nunca quebra a classe', () => {
    render(<Button variant="roxo-neon">X</Button>);
    expect(screen.getByRole('button')).toHaveClass('mf-btn--secondary');
  });

  test('loading desabilita, marca aria-busy e mostra o spinner sem esconder o rótulo', () => {
    render(<Button loading>Entrar com o Facebook</Button>);
    const botao = screen.getByRole('button', { name: 'Entrar com o Facebook' });
    expect(botao).toBeDisabled();
    expect(botao).toHaveAttribute('aria-busy', 'true');
    expect(botao.querySelector('.mf-spin')).toBeInTheDocument();
  });

  test('disabled impede o clique', async () => {
    const aoClicar = vi.fn();
    render(<Button disabled onClick={aoClicar}>Apagar</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'Apagar' }));
    expect(aoClicar).not.toHaveBeenCalled();
  });

  test('size sm e icon adicionam as classes certas', () => {
    render(<Button size="sm" icon aria-label="Fechar">×</Button>);
    expect(screen.getByRole('button', { name: 'Fechar' })).toHaveClass('mf-btn--sm', 'mf-btn--icon');
  });
});
