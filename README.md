# Toma a toma

La medicación de tu familia, compartida: quién le dio qué medicina, a qué hora y cuándo toca la siguiente.
Para cuidar entre varios a niños, mayores y también mascotas.

**App:** https://jerotsv.github.io/toma-a-toma/ (con grupos reales o con una familia de ejemplo que se guarda solo en tu móvil).

> Toma a toma no recomienda dosis ni sustituye al médico: solo apunta lo que la familia ha decidido.

## Qué hace

- **Grupos privados por invitación**, como en WhatsApp: «Casa», «Papás»… Se entra sin registro con un enlace que vale 48 horas y que un administrador puede anular. Lo que da cada uno llega al momento a los demás móviles, y funciona sin conexión (se envía al volver).
- **Actualizaciones sin sorpresas:** cuando hay una versión nueva, la app ofrece «Actualizar»; si no se pulsa, se usa la próxima vez que se abra.
- **Administradores:** invitan, quitan miembros, nombran a otros administradores y pueden borrar el grupo. Si se va el último, pasa a serlo quien lleva más tiempo; un grupo vacío se borra. A quien quitan no puede volver con un enlace antiguo.
- **Si alguien pierde el móvil:** un administrador le quita del grupo (quien encuentre el móvil deja de verlo) y le manda un enlace nuevo; el grupo sigue igual, con su historial. Por eso, si un grupo con más gente tiene un solo administrador, la app sugiere nombrar a otro.
- **Pastillero por grupo:** una fila por medicina y tres compartimentos (mañana, tarde y noche) con lo que ya se dio, el botón «Dar ahora» o la hora de la próxima.
- **Vista «Ahora»:** lo que toca en todos tus grupos, lo más urgente arriba.
- **Dos tipos de medicina:** con horario fijo («cada 8 h») o si hace falta (mínimo de horas entre tomas y máximo al día). Se pueden alternar dos (p. ej. paracetamol e ibuprofeno).
- **Tratamientos con fin** («día 4 de 7»), que pasan solos a «Terminados» y se pueden ampliar, o **sin fin** (de por vida).
- **Avisos que no bloquean:** si es antes de tiempo o si otra persona la acaba de dar. La toma queda marcada como «antes de tiempo».
- **Deshacer** durante 10 segundos y **apuntar tomas anteriores**.
- **Cualquiera del grupo** puede cambiar la hora de la próxima toma, con confirmación; el cambio queda a la vista con su nombre.
- **Avisos en el móvil** cuando toca una toma y, si a los 15 minutos nadie la ha apuntado, otra vez. Cada uno elige en cada grupo si los quiere y si quiere enterarse de las tomas que dan los demás, y puede poner horas de silencio. En iPhone, con la app instalada en la pantalla de inicio.
- **Historial** de 12 meses, **modo noche** para dar medicinas a oscuras, **español e inglés** y se instala como app (PWA).

## Privacidad y seguridad

- Las medicinas de una persona son datos de salud (RGPD art. 9): para crear un grupo o unirse hay que aceptarlo con una casilla, y queda la fecha. La política de privacidad completa está en la app (bienvenida, crear, unirse y Ajustes). Responsable: Jerónimo Tostado, jeronimotsv@gmail.com.
- **Borrar mis datos** (Ajustes): sale de todos los grupos, borra tu usuario, tus avisos y tu nombre (en el historial pasa a «Antiguo miembro»). Los grupos sin uso en 12 meses y las sesiones sin grupos que no se abren en 12 meses se borran solos.

- Los grupos se guardan en Supabase, en la Unión Europea (Frankfurt). Recomendamos apodos; no se piden edad, peso ni datos de contacto.
- Las reglas de quién puede ver y cambiar qué están en la propia base de datos (`supabase/migrations`), no en la app: quien no es del grupo no ve nada, una toma solo la puede apuntar quien la da (y con su nombre), nadie puede borrar el historial de otros, y solo los administradores invitan, quitan miembros o borran el grupo. Las prueban 111 tests (`supabase/tests`) en cada cambio.
- Supabase (plan gratis) pausa el proyecto tras 7 días sin uso. Para evitarlo, una tarea diaria de GitHub (`.github/workflows/despertar.yml`) llama a la función `ping`, que solo responde «ok» y no lee ningún dato.
- El tiempo real va por un canal privado de cada grupo: solo lo escuchan sus miembros y no lleva datos (avisa de que hay cambios y la app los pide con sus permisos).
- El historial se borra solo a los 12 meses.
- Los avisos van cifrados para cada móvil: el servicio que los entrega (Google, Apple, Mozilla) no puede leerlos. Solo el servidor tiene la clave que los firma, y solo el reloj de la base de datos puede pedir que se manden.

## Próximos pasos

1. Botiquín con caducidades e historial en PDF para el médico.

## Desarrollo

```sh
npm install
npx supabase start   # Supabase local en Docker (la primera vez descarga las imágenes)
npm run dev          # http://localhost:5173/toma-a-toma/
npm run check        # tipos, revisión del código y tests
npm run test:db      # reglas de seguridad de la base de datos (pgTAP)
npm run build
```

Para el desarrollo local, crea `.env.local` con `VITE_SUPABASE_URL` y `VITE_SUPABASE_KEY` (los da `npx supabase status`). Sin ellas, la app funciona solo con la familia de ejemplo.

**Base de datos en producción:** los cambios de `supabase/migrations` se aplican en el proyecto de Supabase (editor SQL o `npx supabase db push`). La web publicada recibe la dirección y la clave pública como variables del repositorio (`VITE_SUPABASE_URL`, `VITE_SUPABASE_KEY`).

- React, TypeScript, Tailwind y Vite; PWA con `vite-plugin-pwa`.
- Los grupos reales: `src/data/cloud.ts` (filas ↔ app y peticiones) y `src/data/useCloud.ts` (bandeja de salida sin conexión y tiempo real).
- **Avisos:** cada minuto, pg_cron llama a la función `supabase/functions/avisos`, que decide qué toca con `src/domain/reminders.ts` (las mismas reglas que la pantalla) y lo manda con `src/server/push.ts`. Cada aviso se apunta en `notices_sent` para no repetirlo. GitHub Actions publica la función si existen el secreto `SUPABASE_ACCESS_TOKEN` y la clave `VAPID_PRIVATE_KEY` (la pública es la variable `VITE_VAPID_PUBLIC_KEY`); el reloj se programa una vez con `supabase/produccion/programar-avisos.sql`.
- Las reglas de las tomas están en `src/domain/schedule.ts` (funciones puras con sus tests) y todos los cambios de datos pasan por `src/data/store.ts`.
- GitHub Actions pasa los tipos, la revisión, los tests y las reglas de la base de datos antes de publicar en GitHub Pages; si algo falla, no se publica.

## Licencia

MIT
