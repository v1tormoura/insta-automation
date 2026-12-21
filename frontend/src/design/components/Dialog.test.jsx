// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { useState } from 'react';
import { describe, test, expect, vi, afterEach } from 'vitest';
import { render, screen, cleanup, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Dialog from './Dialog';

afterEach(cleanup);

/* O foco inicial e o de volta usam setTimeout(0) — dar um tique pro
   navegador de mentira (jsdom) processar antes de checar o foco. */
const proximoTique = () => new Promise(r => setTimeout(r, 0));

describe('Dialog', () => {
  test('fechado não renderiza nada', () => {
    render(<Dialog open={false} onClose={() => {}}>conteúdo</Dialog>);
    expect(screen.queryByText('conteúdo')).not.toBeInTheDocument();
  });

  test('aberto, mostra título, conteúdo e rodapé', () => {
    render(<Dialog open onClose={() => {}} title="Escolher capa" footer={<button type="button">Confirmar</button>}>corpo aqui</Dialog>);
    expect(screen.getByRole('dialog', { name: 'Escolher capa' })).toBeInTheDocument();
    expect(screen.getByText('corpo aqui')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Confirmar' })).toBeInTheDocument();
  });

  test('Esc chama onClose', async () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="x">y</Dialog>);
    await userEvent.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('clicar no X chama onClose', async () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="x">y</Dialog>);
    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('clicar no fundo (fora da caixa) chama onClose; clicar dentro, não', async () => {
    const onClose = vi.fn();
    render(<Dialog open onClose={onClose} title="x">y</Dialog>);
    fireEvent.mouseDown(screen.getByText('y'));
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.mouseDown(screen.getByRole('dialog').parentElement);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  test('ao abrir, o foco vai pro container (não pro X de fechar nem pro primeiro botão do corpo)', async () => {
    render(<Dialog open onClose={() => {}} title="x"><button type="button">Primeiro</button></Dialog>);
    await proximoTique();
    expect(screen.getByRole('dialog')).toHaveFocus();
  });

  test('com data-autofoco, o foco vai pro elemento marcado em vez do container', async () => {
    render(<Dialog open onClose={() => {}} title="x"><input data-autofoco placeholder="buscar" /></Dialog>);
    await proximoTique();
    expect(screen.getByPlaceholderText('buscar')).toHaveFocus();
  });

  test('ao fechar, o foco volta pra quem tinha antes de abrir', async () => {
    function Tela() {
      const [aberto, setAberto] = useState(false);
      return (
        <>
          <button type="button" onClick={() => setAberto(true)}>Abrir</button>
          <Dialog open={aberto} onClose={() => setAberto(false)} title="x"><button type="button">Dentro</button></Dialog>
        </>
      );
    }
    render(<Tela />);
    const abrir = screen.getByRole('button', { name: 'Abrir' });
    abrir.focus();
    await userEvent.click(abrir);
    await proximoTique();
    await userEvent.keyboard('{Escape}');
    expect(abrir).toHaveFocus();
  });
});
