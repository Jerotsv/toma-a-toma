# Toma a toma

La medicación de tu familia, compartida: quién le dio qué medicina, a qué hora y cuándo toca la siguiente.
Para cuidar entre varios a niños, mayores y también mascotas.

**Demo:** https://jerotsv.github.io/toma-a-toma/ (con una familia de ejemplo que se guarda solo en tu móvil).

> Toma a toma no recomienda dosis ni sustituye al médico: solo apunta lo que la familia ha decidido.

## Qué hace (versión 1: demo)

- **Pastillero por grupo:** una fila por medicina y tres compartimentos (mañana, tarde y noche) con lo que ya se dio, el botón «Dar ahora» o la hora de la próxima.
- **Vista «Ahora»:** lo que toca en todos tus grupos, lo más urgente arriba.
- **Dos tipos de medicina:** con horario fijo («cada 8 h») o si hace falta (mínimo de horas entre tomas y máximo al día). Se pueden alternar dos (p. ej. paracetamol e ibuprofeno).
- **Tratamientos con fin** («día 4 de 7»), que pasan solos a «Terminados» y se pueden ampliar, o **sin fin** (de por vida).
- **Avisos que no bloquean:** si es antes de tiempo o si otra persona la acaba de dar. La toma queda marcada como «antes de tiempo».
- **Deshacer** durante 10 segundos y **apuntar tomas anteriores**.
- **Los administradores** pueden cambiar la hora de la próxima toma, con confirmación; el cambio queda a la vista.
- **Historial** de 12 meses, **modo noche** para dar medicinas a oscuras, **español e inglés** y se instala como app (PWA).

## Próximos pasos

1. Grupos reales con invitación (enlace de 48 h), sincronizados entre móviles (Supabase en la UE, cada grupo solo ve lo suyo).
2. Notificaciones: aviso cuando toca y segundo aviso a los 15 minutos si nadie la ha dado.
3. Botiquín con caducidades e historial en PDF para el médico.

## Desarrollo

```sh
npm install
npm run dev      # http://localhost:5173/toma-a-toma/
npm run check    # tipos, revisión del código y tests
npm run build
```

- React, TypeScript, Tailwind y Vite; PWA con `vite-plugin-pwa`.
- Las reglas de las tomas están en `src/domain/schedule.ts` (funciones puras con sus tests) y todos los cambios de datos pasan por `src/data/store.ts`.
- GitHub Actions pasa los tipos, la revisión y los tests antes de publicar en GitHub Pages; si algo falla, no se publica.

## Licencia

MIT
