// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Select from './Select';

/* jsdom não implementa a API de Pointer Events usada pelo Radix (Select
   abre por baixo via ponteiro, não só clique) — sem o polyfill, o próprio
   Radix lança `hasPointerCapture is not a function` ao abrir. */
if (!Element.prototype.hasPointerCapture) {
  Element.prototype.hasPointerCapture = () => false;
  Element.prototype.setPointerCapture = () => {};
  Element.prototype.releasePointerCapture = () => {};
}
if (!Element.prototype.scrollIntoView) Element.prototype.scrollIntoView = () => {};

afterEach(cleanup);

const OPCOES = [
  { value: '7d', label: 'Últimos 7 dias' },
  { value: '30d', label: 'Últimos 30 dias' },
];

describe('Select', () => {
  test('mostra o rótulo da opção escolhida no gatilho', () => {
    render(<Select value="7d" onValueChange={() => {}} options={OPCOES} aria-label="Período" />);
    expect(screen.getByRole('combobox', { name: 'Período' })).toHaveTextContent('Últimos 7 dias');
  });

  test('sem valor, mostra o placeholder', () => {
    render(<Select value={undefined} onValueChange={() => {}} options={OPCOES} placeholder="Escolha o período" aria-label="Período" />);
    expect(screen.getByRole('combobox')).toHaveTextContent('Escolha o período');
  });

  test('abre e escolher uma opção chama onValueChange com o value certo', async () => {
    const onValueChange = vi.fn();
    render(<Select value="7d" onValueChange={onValueChange} options={OPCOES} aria-label="Período" />);
    await userEvent.click(screen.getByRole('combobox'));
    await userEvent.click(await screen.findByRole('option', { name: 'Últimos 30 dias' }));
    expect(onValueChange).toHaveBeenCalledWith('30d');
  });

  test('disabled impede abrir', () => {
    render(<Select value="7d" onValueChange={() => {}} options={OPCOES} disabled aria-label="Período" />);
    expect(screen.getByRole('combobox')).toHaveAttribute('data-disabled');
  });
});
