import * as RadixTooltip from '@radix-ui/react-tooltip';
import useContainerDePortal from './useContainerDePortal';
import './Tooltip.css';

/**
 * Tooltip — sobre @radix-ui/react-tooltip. Até aqui, a explicação de um
 * ícone ou botão truncado era o atributo `title` nativo: funciona, mas o
 * balão do navegador não respeita o tema (aparece em cinza do sistema
 * operacional, nunca no escuro/claro do produto), demora ~1s pra aparecer
 * sempre, e não é alcançável por teclado em todo navegador.
 *
 * `asChild` no Trigger: o filho vira o próprio elemento que recebe os
 * eventos (hover, foco), sem um `<button>`/`<span>` extra por cima — o que
 * importa quando o filho já é, por exemplo, um botão com o próprio estilo.
 *
 * Sem `content`, devolve só os filhos: uma dica vazia não deveria exigir
 * que quem chama se lembre de pular o componente inteiro.
 */
export default function Tooltip({ children, content, side = 'top', delayDuration = 300 }) {
  const container = useContainerDePortal();
  if (!content) return children;
  return (
    <RadixTooltip.Provider delayDuration={delayDuration}>
      <RadixTooltip.Root>
        <RadixTooltip.Trigger asChild>{children}</RadixTooltip.Trigger>
        <RadixTooltip.Portal container={container}>
          <RadixTooltip.Content className="mf-tooltip" side={side} sideOffset={6}>
            {content}
            <RadixTooltip.Arrow className="mf-tooltip__seta" width={9} height={5} />
          </RadixTooltip.Content>
        </RadixTooltip.Portal>
      </RadixTooltip.Root>
    </RadixTooltip.Provider>
  );
}
