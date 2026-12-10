-- CONTRATO DO CLIENTE
-- Nível do cliente (Ouro / Prata / Bronze), serviços mensais contratados
-- (Institucionais, Ofertas, Vídeos, TV, WhatsApp) e dados extras do cliente
-- (Grupos de WhatsApp, Cartão da Loja, Entrega, E-commerce, Encomenda Padaria, Açougue).
ALTER TABLE public.calendar_clients
  ADD COLUMN IF NOT EXISTS contract_data JSONB;
