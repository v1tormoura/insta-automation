// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeAll, expect, test, vi } from 'vitest';
import { useState } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import EscolhaDeTempo from './EscolhaDeTempo';

beforeAll(() => {
  Element.prototype.hasPointerCapture ||= () => false;
  Element.prototype.scrollIntoView ||= () => {};
});
afterEach(cleanup);

function Tela({ inicial = 0, aoMudar }) {
  const [v, setV] = useState(inicial);
  return <EscolhaDeTempo rotulo="Intervalo" nenhum="Sem intervalo" opcoes={[15, 30, 60]} valor={v} onChange={x => { setV(x); aoMudar(x); }} />;
}
const botao = nome => screen.getByRole('button', { name: nome });

test('um toque escolhe o tempo, sem abrir campo', async () => {
  const aoMudar = vi.fn();
  render(<Tela aoMudar={aoMudar} />);
  await userEvent.click(botao('30 min'));
  expect(aoMudar).toHaveBeenLastCalledWith(30);
  expect(botao('30 min')).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByRole('textbox')).toBeNull();
});

test('trocar a unidade muda o tempo de verdade', async () => {
  const aoMudar = vi.fn();
  render(<Tela aoMudar={aoMudar} />);
  await userEvent.click(botao('Outro'));
  const campo = screen.getByRole('textbox', { name: 'Intervalo' });
  await userEvent.clear(campo);
  await userEvent.type(campo, '3');
  expect(aoMudar).toHaveBeenLastCalledWith(3);
  await userEvent.click(screen.getByRole('combobox'));
  await userEvent.click(await screen.findByRole('option', { name: 'horas' }));
  expect(aoMudar).toHaveBeenLastCalledWith(180);
  expect(campo).toHaveValue('3');
});

test('campo apagado volta a mostrar o que está valendo', async () => {
  render(<Tela inicial={45} aoMudar={() => {}} />);
  const campo = screen.getByRole('textbox', { name: 'Intervalo' });
  expect(campo).toHaveValue('45');
  await userEvent.clear(campo);
  await userEvent.tab();
  expect(campo).toHaveValue('45');
});
