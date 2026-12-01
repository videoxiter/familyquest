-- Будущие экземпляры прежних нулевых шаблонов тоже получают положительную оценку.
update public.task_templates
set base_weight=4,kind='quest',approval='review'
where base_weight=0;

drop trigger if exists require_template_reward on public.task_templates;
create trigger require_template_reward before insert or update of base_weight,active on public.task_templates
for each row execute function public.require_template_reward();
