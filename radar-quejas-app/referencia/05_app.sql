-- =========================================================
-- Radar de Quejas (PagoYa) · Backend de la interfaz web
-- Correr después de 04_agente.sql
--
-- La página web NUNCA se conecta a Supabase: llama a webhooks de n8n.
-- n8n usa un usuario propio para la app ("app_radar"), con mínimo privilegio:
--   - lee solo las vistas de reportes (igual que el agente)
--   - solo puede ejecutar 2 funciones: registrar una aprobación y una corrección
--     (no tiene permiso directo sobre ninguna tabla: no borra ni modifica)
-- =========================================================

-- 1. Auditoría de correcciones de la analista (brecha 5 de la auditoría UX)
create table correcciones (
  id               bigint generated always as identity primary key,
  id_solicitud     text not null references quejas (id_solicitud),
  motivo_original  text not null references dim_motivo (motivo),
  motivo_corregido text not null references dim_motivo (motivo),
  nota             text not null check (length(trim(nota)) >= 5),
  usuario          text not null,
  corregido_en     timestamptz not null default now()
);
alter table correcciones enable row level security;

-- 2. Una corrección también crea una clasificación nueva hecha por una persona.
--    Como v_clasificacion_actual toma la más reciente, el panel se actualiza
--    solo y la clasificación original de la IA queda guardada (historial).
create function registrar_correccion(p_id text, p_motivo text, p_nota text, p_usuario text)
returns json language sql security definer set search_path = public as $$
  with original as (
    select motivo_ia from v_clasificacion_actual where id_solicitud = p_id
  ),
  c as (
    insert into correcciones (id_solicitud, motivo_original, motivo_corregido, nota, usuario)
    select p_id, motivo_ia, p_motivo, p_nota, p_usuario from original
    returning *
  ),
  nueva as (
    insert into clasificaciones (id_solicitud, motivo_ia, con_duda, resumen, modelo, version_prompt)
    select id_solicitud, motivo_corregido, false, 'Corregido por ' || usuario || ': ' || nota,
           'humano:' || usuario, 'correccion-manual'
    from c
    returning id
  )
  select json_build_object('ok', count(*) = 1, 'id_solicitud', p_id, 'motivo', p_motivo)
  from nueva;
$$;

-- 3. Aprobación (o devolución) del informe semanal, con rastro en revisiones
create function registrar_aprobacion(p_estado text, p_revisor text, p_comentarios text)
returns json language sql security definer set search_path = public as $$
  insert into revisiones (revisor, estado, comentarios)
  values (p_revisor, p_estado, p_comentarios)
  returning json_build_object('ok', true, 'id', id, 'estado', estado, 'revisado_en', revisado_en);
$$;

-- 4. Historial de una queja: lo que hizo la IA y lo que hicieron las personas
create view reportes.historial_queja as
select id_solicitud,
       clasificado_en as fecha,
       case when modelo like 'humano:%' then 'Persona' else 'IA' end as actor,
       case when modelo like 'humano:%' then substr(modelo, 8) else modelo || ' · prompt ' || version_prompt end as quien,
       motivo_ia as motivo,
       con_duda
from public.clasificaciones;

-- 5. Usuario de la app (cambia la contraseña)
create role app_radar login password 'CAMBIA-ESTA-CONTRASEÑA';
grant usage  on schema reportes to app_radar;
grant select on all tables in schema reportes to app_radar;
revoke execute on function registrar_correccion(text, text, text, text) from public, anon, authenticated;
revoke execute on function registrar_aprobacion(text, text, text)        from public, anon, authenticated;
grant  execute on function registrar_correccion(text, text, text, text) to app_radar;
grant  execute on function registrar_aprobacion(text, text, text)        to app_radar;
alter role app_radar set statement_timeout = '5s';

-- El agente también puede leer el historial (sin datos personales)
grant select on reportes.historial_queja to agente_radar;

-- 6. Comprobación: app_radar NO debe poder leer tablas de public
--    (correr conectado como app_radar; debe dar "permission denied")
-- select * from public.quejas limit 1;
