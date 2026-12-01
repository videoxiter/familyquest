-- Серверный отправитель читает подписки и удаляет истёкшие токены.
-- Пользовательские роли по-прежнему работают через RPC.
grant select,delete on public.push_subscriptions to service_role;
