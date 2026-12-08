-- Notificações: só o que importa (pedido de 08/12/2026) — views da conta
-- quando bate uma marca boa (um aviso por conta), publicado e views nos
-- stories. O Resumo do dia saiu; os outros avisos ficam desligados (dá para
-- ligar de novo em Notificações). Vale também para quem já tinha salvo.

update settings
set value = jsonb_set(
  value - 'resumo',
  '{ativos}',
  (coalesce(value -> 'ativos', '{}'::jsonb) - 'global') || '{
    "contaViews": true, "storyViews": true, "postPublicado": true,
    "contentViews": false, "reach": false, "erroPublicacao": false, "contaCaiu": false,
    "cotaApi": false, "envioIniciado": false, "envioConcluido": false, "novoCadastro": false,
    "vendaWebhook": false, "checkoutWebhook": false, "leadWebhook": false,
    "sessoes": false, "fila": false, "erros": false, "envioParado": false, "normalizado": false
  }'::jsonb
)
where key like 'smartActivity:%' and jsonb_typeof(value) = 'object';

-- Os resumos que já estavam na Central.
delete from notificacoes where event_type in ('resumo', 'resumoMarcos');
