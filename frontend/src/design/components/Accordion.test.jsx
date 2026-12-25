// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Accordion from './Accordion';

afterEach(cleanup);

const ITENS = [
  { value: 'a', title: 'Como funciona o intervalo?', content: 'Explicação do intervalo.' },
  { value: 'b', title: 'Posso usar proxy?', content: 'Explicação do proxy.' },
];

describe('Accordion', () => {
  test('começa tudo fechado (sem defaultValue) e mostra os títulos', () => {
    render(<Accordion items={ITENS} aria-label="Perguntas" />);
    expect(screen.getByRole('button', { name: 'Como funciona o intervalo?' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Posso usar proxy?' })).toHaveAttribute('aria-expanded', 'false');
  });

  test('type="single": abrir uma seção fecha a outra', async () => {
    render(<Accordion items={ITENS} type="single" aria-label="Perguntas" />);
    await userEvent.click(screen.getByRole('button', { name: 'Como funciona o intervalo?' }));
    expect(screen.getByRole('button', { name: 'Como funciona o intervalo?' })).toHaveAttribute('aria-expanded', 'true');
    await userEvent.click(screen.getByRole('button', { name: 'Posso usar proxy?' }));
    expect(screen.getByRole('button', { name: 'Como funciona o intervalo?' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Posso usar proxy?' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('type="multiple": as duas podem ficar abertas ao mesmo tempo', async () => {
    render(<Accordion items={ITENS} type="multiple" aria-label="Perguntas" />);
    await userEvent.click(screen.getByRole('button', { name: 'Como funciona o intervalo?' }));
    await userEvent.click(screen.getByRole('button', { name: 'Posso usar proxy?' }));
    expect(screen.getByRole('button', { name: 'Como funciona o intervalo?' })).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('button', { name: 'Posso usar proxy?' })).toHaveAttribute('aria-expanded', 'true');
  });

  test('item disabled não abre', async () => {
    render(<Accordion items={[{ ...ITENS[0], disabled: true }]} aria-label="Perguntas" />);
    const gatilho = screen.getByRole('button', { name: 'Como funciona o intervalo?' });
    expect(gatilho).toBeDisabled();
    await userEvent.click(gatilho);
    expect(gatilho).toHaveAttribute('aria-expanded', 'false');
  });
});
