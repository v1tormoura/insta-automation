-- Os stories da tela Stories passam a ter registro em `posts`, como as outras
-- publicações: aparecem na Fila e nos Logs, e dá para reenviar o que falhou. O
-- texto escrito sobre a mídia fica aqui para o reenvio sair igual.
alter table posts add column if not exists texto_livre jsonb;
