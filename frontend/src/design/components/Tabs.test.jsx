// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Tabs from './Tabs';

afterEach(cleanup);

const ABAS = [
  { value: 'recentes', label: 'Recentes' },
  { value: 'populares', label: 'Populares' },
];

describe('Tabs', () => {
  test('mostra as duas abas e marca a ativa com aria-selected', () => {
    render(
      <Tabs value="recentes" onValueChange={() => {}} tabs={ABAS} aria-label="Ordenar">
        <Tabs.Content value="recentes">conteúdo recentes</Tabs.Content>
        <Tabs.Content value="populares">conteúdo populares</Tabs.Content>
      </Tabs>,
    );
    expect(screen.getByRole('tab', { name: 'Recentes' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: 'Populares' })).toHaveAttribute('aria-selected', 'false');
  });

  test('clicar numa aba chama onValueChange com o value dela', async () => {
    const onValueChange = vi.fn();
    render(
      <Tabs value="recentes" onValueChange={onValueChange} tabs={ABAS} aria-label="Ordenar">
        <Tabs.Content value="recentes">a</Tabs.Content>
        <Tabs.Content value="populares">b</Tabs.Content>
      </Tabs>,
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Populares' }));
    expect(onValueChange).toHaveBeenCalledWith('populares');
  });

  test('só o painel da aba ativa existe no DOM (o Radix nem monta os outros)', () => {
    render(
      <Tabs value="populares" onValueChange={() => {}} tabs={ABAS} aria-label="Ordenar">
        <Tabs.Content value="recentes">conteúdo recentes</Tabs.Content>
        <Tabs.Content value="populares">conteúdo populares</Tabs.Content>
      </Tabs>,
    );
    expect(screen.getByText('conteúdo populares')).toBeVisible();
    expect(screen.queryByText('conteúdo recentes')).not.toBeInTheDocument();
  });
});
