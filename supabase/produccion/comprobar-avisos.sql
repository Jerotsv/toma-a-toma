-- Comprobar que el reloj de los avisos funciona. Solo lee: no cambia nada.
-- Pegar en el SQL Editor de Supabase unos minutos después de programar-avisos.sql.
select
  (select count(*) from cron.job where jobname = 'avisos') as reloj_programado,       -- 1
  (select count(*) from vault.secrets where name = 'avisos_clave') as clave_creada,   -- 1
  (select count(*) from cron.job_run_details d join cron.job j using (jobid)
     where j.jobname = 'avisos' and d.start_time > now() - interval '10 minutes') as vueltas_10_min,  -- unas 10
  (select string_agg(distinct status_code::text, ', ') from net._http_response
     where created > now() - interval '10 minutes') as respuestas_funcion;           -- 200
