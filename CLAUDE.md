# Toma a toma

PWA para cuidar entre varios a quien toma medicinas (niños, mayores y mascotas): quién le dio qué, a qué hora y cuándo toca la siguiente. Grupos privados por invitación, como los de mensajería («Casa», «Papás»). Publicada en https://jerotsv.github.io/toma-a-toma/ (repositorio `Jerotsv/toma-a-toma`). Es el segundo proyecto destacado del portfolio (`Jerotsv/Jerotsv.github.io`), después de Sombra (`Jerotsv/sombra`).

El `README.md` explica qué hace la app y cómo arrancarla. Este archivo recoge **cómo trabajar aquí y por qué las cosas son como son**. Si una decisión cambia, actualízalo.

## Cómo trabajar con el autor

- Habla español y tiene perfil UX/UI y de desarrollador junior. Explica las decisiones en lenguaje claro, sin jerga, y **siempre en español** (también las preguntas y los resúmenes).
- Antes de algo grande, propón opciones (con una recomendada) y deja que decida.
- Las decisiones de abajo ya están tomadas: no las reabras salvo que lo pida.
- Todo vive en GitHub y se publica desde GitHub Actions. Nada puede depender de archivos locales.
- Nunca publiques datos personales del autor (teléfono, dirección). Contacto solo por correo.
- Identidad de git: "Jerónimo Tostado" <187495925+Jerotsv@users.noreply.github.com>. Mensajes de commit en español.

## Tests (norma en todos sus proyectos)

**Cada cambio va con sus tests y `npm run check` debe pasar antes de subir.** GitHub Actions (`publicar.yml`) pasa tipos, revisión del código, tests de la app y tests de la base de datos antes de publicar; si algo falla, no se publica. Si arreglas un fallo, primero escribe el test que lo reproduce.

- `npm run check` = `typecheck` + `lint` (ESLint con jsx-a11y, 0 avisos) + `npm test` (Vitest). 139 tests de la app.
- `npm run test:db` = reglas de la base de datos con pgTAP (`supabase/tests/database`), 111 tests. Necesita `npx supabase start` (Docker).
- Si cambian los números, actualízalos en el README y en el caso de estudio del portfolio (`src/content.ts` de `Jerotsv.github.io`, ES y EN).
- Los tests de interfaz llevan `// @vitest-environment jsdom` al principio. `src/test/setup.ts` pone un `localStorage` en memoria (Node 26 tapa el de jsdom).
- Ojo con los tests que dependen de la hora del día: fija el reloj o prepara los datos para que no fallen a ciertas horas.

## Decisiones de producto

- **Entrar:** sin registro. Enlace de invitación que vale 48 h, para varias personas, y que un admin puede anular. Sesión anónima de Supabase. Un solo nombre por persona en todos sus grupos.
- **Roles:** quien crea el grupo es admin y puede nombrar a otros. Los admins invitan, quitan miembros y borran el grupo. Cualquiera añade medicinas, da tomas y **cambia la hora de la próxima** (con confirmación; queda a la vista con su nombre). Si se va el último admin, lo es quien lleva más tiempo; un grupo vacío se borra. A quien quitan no puede volver con un enlace antiguo.
- **Si alguien pierde el móvil** (sustituye a «recuperar con el correo», que se descartó): un admin le quita del grupo y le manda un enlace nuevo; el grupo sigue igual. Si un grupo con más gente tiene un solo admin, la ficha del grupo sugiere nombrar a otro, y «¿Alguien ha perdido el móvil?» explica los pasos.
- **Quién toma la medicina:** un perfil, no un usuario: nombre, color e icono (huella para mascotas). Sin edad ni peso.
- **Medicinas:** horario fijo («cada 8 h») o «si hace falta» (mínimo de horas entre tomas y máximo al día); se pueden alternar dos; con fin («día 4 de 7», pasan solas a «Terminados» y se pueden ampliar) o sin fin.
- **La próxima toma** cuenta desde la que se dio de verdad.
- **Avisa pero no bloquea:** si es antes de tiempo o si otro la acaba de dar («X la dio hace 1 minuto»). Deshacer 10 s, apuntar tomas anteriores, todo cambio se ve en el historial. Funciona sin conexión.
- **Avisos en el móvil:** cuando toca y, si a los 15 min nadie la apuntó, otra vez (solo una). Cada persona elige en cada grupo: «cuando toca» (sí de entrada) y «cuando otra persona da una toma» (no de entrada). Horas de silencio en Ajustes. En iPhone solo con la app instalada en la pantalla de inicio (iOS 16.4+). Se descartó la alarma del móvil.
- **Pantallas:** «Ahora» con lo que toca en todos los grupos (lo más urgente arriba) y una pestaña por grupo. Historial de 12 meses. Modo noche. ES/EN.
- **No recomienda dosis** y lo dice claramente: no es un producto sanitario, los avisos pueden fallar y ante una urgencia, 112. Nunca debe calcular ni sugerir dosis (dejaría de ser una app de notas y pasaría a ser un producto sanitario).
- **Privacidad (dic. 2026, revisión legal):** son datos de salud (RGPD art. 9.2.a), así que crear o unirse exige marcar la casilla de consentimiento y se guarda `members.consented_at`. La política completa vive en `privacySections` de `src/i18n.ts` (ES/EN) y se ve en la bienvenida, al crear, al unirse y en Ajustes; si cambia lo que se guarda o cuánto tiempo, actualízala y su fecha. Responsable y contacto: Jerónimo Tostado, jeronimotsv@gmail.com. «Borrar mis datos» en Ajustes (`delete_my_data`) y borrado automático de grupos y sesiones sin uso en 12 meses (`olvidar_lo_parado`, cada noche). Los avisos siguen mostrando la medicina y el nombre en la pantalla de bloqueo (decisión del autor), y la política lo explica. El acuerdo de tratamiento de datos (DPA) de Supabase no se firma: forma parte de sus condiciones de uso (https://supabase.com/legal/dpa); se consulta ahí cuando haga falta (enseña la versión vigente). El permiso escrito de Forestadent también está guardado.
- **Demo:** familia de ejemplo que solo se guarda en el móvil, sin cuenta.
- **Próximos pasos (fase 2):** botiquín con caducidades e historial en PDF para el médico.
- **Para el caso de estudio:** «Mi Pastillero» es un recordatorio personal, no cuidado compartido.
- **Nombre:** «Toma a toma». La otra opción que se barajó fue «Desvelo».

## Aspecto

- Diseño «C · Pastillero»: una fila por medicina y tres compartimentos (mañana, tarde, noche).
- Paleta «C3 · Verde agua»: fondo #e1f1ee, tinta #1b2f2d, marca #227a72, acento #d9607f. Tipografía Nunito.
- Logo 1: un arco casi cerrado con un punto.
- Lienzo de diseño original: https://claude.ai/artifact/95GHVCqVBatUoc1hTLh9eM (en la cuenta de Claude con la que se hizo).

## Dónde está cada cosa

- `src/domain/`: reglas puras con sus tests. `schedule.ts` (estado de cada medicina, próxima toma), `reminders.ts` (qué avisos mandar, horas de silencio). Los dos los usa también el servidor: importan con extensión `.ts` (Deno lo necesita; `allowImportingTsExtensions` en `tsconfig.json`).
- `src/data/`: `store.ts` (todos los cambios de datos pasan por aquí), `cloud.ts` (filas ↔ app y peticiones a Supabase), `useCloud.ts` (bandeja de salida sin conexión y tiempo real), `push.ts` (activar avisos en el móvil), `sample.ts` (familia de ejemplo).
- `src/components/`: pantallas. `Notifications.tsx` = avisos en Ajustes y en cada grupo. `GroupSheet.tsx` = miembros, invitar, admins.
- `src/server/`: lógica de la función de avisos que se prueba en Node (`avisos.ts`, `push.ts` con cifrado Web Push).
- `public/push-sw.js`: muestra el aviso en el móvil (lo carga el service worker de vite-plugin-pwa con `importScripts`).
- `src/i18n.ts`: todos los textos ES/EN.
- `supabase/migrations/`: la base de datos y **todas las reglas de seguridad** (RLS por grupo, funciones `security definer`).
- `supabase/functions/avisos/`: la función que manda los avisos (Deno). (El «ping» de `despertar.yml` no es una función de esta carpeta: es la función SQL `public.ping`, que solo responde «ok».)
- `supabase/produccion/`: SQL que se pega a mano en producción (`programar-avisos.sql`) y consultas de solo lectura para comprobar (`comprobar-avisos.sql`, `diagnostico-avisos.sql`).
- `.github/workflows/`: `publicar.yml` (tests → función de avisos → web), `comprobar.yml` (lo mismo sin publicar, en cada petición de cambio), `despertar.yml` (llamada diaria para que Supabase no pause el proyecto).

## Producción (Supabase)

- Proyecto `toma-a-toma` en Frankfurt (UE), ref `hfyzlzgcgoelfszvvuyw`, plan gratis.
- La URL y la clave publicable (`sb_publishable_…`) son públicas: están como variables del repositorio `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY`.
- **Nunca pidas ni pegues en el chat la clave secreta (service_role / `sb_secret_…`) ni la contraseña de la base de datos.** Las guarda el autor.
- **Las migraciones no se aplican solas:** el autor pega cada archivo nuevo de `supabase/migrations` en el SQL Editor de Supabase (New query → Run). Después compruébalo desde fuera (por ejemplo con `curl` y la clave publicable).
- En producción, **las funciones SQL nuevas nacen ejecutables por todos (PUBLIC)**: revoca siempre `execute` a `public, anon` y da solo a quien toque, y añade un test pgTAP que lo compruebe.
- Ya aplicadas (dic. 2026): `grupos`, `seguridad`, `hora_todos`, `despertar`, `avisos`, `avisos_permisos`, y `supabase/produccion/programar-avisos.sql`.

### Cómo funcionan los avisos

1. Cada minuto, pg_cron llama con pg_net a la función `avisos`, con la cabecera `x-avisos` = el secreto `avisos_clave` del Vault (se creó dentro de la base de datos; nadie lo ve). La función lo comprueba con `public.avisos_clave_ok` y, si no coincide, contesta 401.
2. La función lee la base de datos (`SUPABASE_DB_URL`), decide qué toca con `src/domain/reminders.ts` y manda cada aviso cifrado con las claves VAPID.
3. Cada aviso se apunta en `notices_sent` para no repetirlo (se limpian a los 3 días). Si un móvil ya no existe (404/410), se borra su suscripción.

Claves en GitHub (Settings → Secrets and variables → Actions):
- Secreto `SUPABASE_ACCESS_TOKEN`: token personal de Supabase con solo tres permisos (Project settings: lectura; Edge Functions y Edge function secrets: escritura). **Si caduca**, falla el paso «funcion-avisos» (la web se publica igual y los avisos siguen llegando): se crea otro con los mismos permisos y se sustituye.
- Secreto `VAPID_PRIVATE_KEY` y variable `VITE_VAPID_PUBLIC_KEY`: la pareja de claves de los avisos. Si se cambian, todos los móviles tendrán que volver a activar los avisos.
- Sin estas claves, el paso de la función se salta y la web se publica igual.

**Si dejan de llegar avisos:** el autor pega `supabase/produccion/diagnostico-avisos.sql` en el SQL Editor y manda captura. Muestra cuántos móviles están apuntados, los avisos mandados en 30 min, las próximas tomas cambiadas a mano y las últimas respuestas de la función (200 = bien).

## Desarrollo local

- Node 22 (`.nvmrc`). Docker para Supabase local.
- Los puertos de Supabase local están en 563xx (API en 56321) porque Windows reserva el rango 54xxx.
- `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` (de `npx supabase status`). Sin ellas, solo funciona la familia de ejemplo.
- Para probar con dos personas, abre la app en dos puertos distintos (cada origen tiene su propia sesión).
- Para probar la función de avisos en local: `npx supabase functions serve avisos --env-file <archivo con claves VAPID de prueba>`.

## Proyectos del autor (todos en GitHub, cuenta Jerotsv)

Cada repositorio tiene su propio `CLAUDE.md` con sus decisiones; léelo antes de tocar nada.

- `Jerotsv/Jerotsv.github.io`: el portfolio y el CV en PDF (https://jerotsv.github.io).
- `Jerotsv/sombra`: rutas a pie por la sombra (https://jerotsv.github.io/sombra). Primer proyecto destacado.
- `Jerotsv/toma-a-toma`: medicación familiar compartida, con Supabase y avisos en el móvil (https://jerotsv.github.io/toma-a-toma). Segundo proyecto destacado.

Normas comunes: el autor habla español y tiene perfil UX/UI (explica en lenguaje claro y en español, propón opciones antes de algo grande); cada cambio va con sus tests y CI no publica si fallan; nunca datos personales (teléfono, dirección) ni claves secretas en el código o en el chat.
