# FORZA conectado a Supabase

Esta versión usa Supabase para:

- registro e inicio de sesión
- perfil del estudiante
- validación de estado y suscripción
- lectura de las 1,500 preguntas
- creación de intentos
- guardado de resultados
- guardado de respuestas

## Ejecutar

Usa Live Server o:

```bash
python -m http.server 8000
```

Abre:

```text
http://localhost:8000
```

## Prueba recomendada

1. Registra un usuario desde la web.
2. Confirma su correo si la confirmación está habilitada.
3. En Supabase, activa su perfil.
4. Crea una suscripción vigente.
5. Inicia sesión y ejecuta una práctica.

## Activar un usuario

```sql
update public.perfiles
set estado = 'activo'
where id = (
  select id from auth.users
  where email = 'correo@ejemplo.com'
);
```

## Suscripción de 1 mes

```sql
insert into public.suscripciones (
  usuario_id, plan_id, fecha_inicio, fecha_vencimiento, activa
)
select
  u.id, p.id, now(), now() + interval '30 days', true
from auth.users u
cross join public.planes p
where u.email = 'correo@ejemplo.com'
  and p.nombre = 'Plan 1 mes';
```

## Suscripción indefinida

```sql
insert into public.suscripciones (
  usuario_id, plan_id, fecha_inicio, fecha_vencimiento, activa
)
select
  u.id, p.id, now(), null, true
from auth.users u
cross join public.planes p
where u.email = 'correo@ejemplo.com'
  and p.nombre = 'Plan indefinido';
```

## Importante

La publishable key puede estar en el navegador. Nunca coloques la `service_role` en estos archivos.
