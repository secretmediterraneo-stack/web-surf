# Secret Surf

Web de previsión de surf, instalable en la pantalla de inicio. Sin compilación.

- `public/`: la web.
- `public/playas.json`: las playas por zonas, cada una [nombre, latitud, longitud, hacia dónde mira en grados].
- `public/mundo.json`: el resto de playas del mundo con nombre en OpenStreetMap, mismo formato; solo salen al buscar.
- `public/enlaces.json`: boyas y webcams. Cada webcam es [nombre, fuente, dirección, latitud, longitud]; fuente 0 Nuvoler, 1 Camaramar, 2 Comunitat Valenciana.
- `servidor/index.js`: función de Cloudflare Workers que lee las boyas de ICATMAR (`/api/boya`) y de la NOAA (`/api/noaa`), y los titulares de DUKE Surf, Surf 30 e ISA (`/api/noticias` y `/api/seleccion`).
- Secret spots: `public/spot.js` es el formulario, con el mapa de Leaflet (`public/mapa/`, BSD-2) y teselas de OpenStreetMap. `servidor/spots.js` los recibe en `/api/spots`, sirve los publicados y enseña la página privada `/revisar`. Se guardan en `servidor/almacen.js`, un Durable Object con SQLite. El que vale es el del proyecto secret-surf; web-surf también lo usa.
- `pages/`: la dirección corta, secret-surf.pages.dev (Cloudflare Pages). Publica una copia de `public/` y pasa lo demás al proyecto secret-surf de Workers, que no hay que borrar. En Cloudflare: carpeta raíz `pages`, orden de construcción `node preparar.mjs`. Para probarla en local hay que cambiar antes el `name` de `pages/wrangler.jsonc`, porque dos proyectos con el mismo nombre se llaman entre sí.
- Mapa de spots y ficha de cada uno: `public/mapa.js`, con el mismo Leaflet. Enseña como mucho 45 spots a la vez, porque Open-Meteo cuenta cada uno contra el límite diario de quien mira; al acercarse salen los demás. La consistencia son los días con olas de 1 m o más del último año.
- Mapa de swells: `public/swells.js`, con el contorno de `public/tierra.json` (lo escribe `herramientas/tierra.py`). GitHub prepara los datos cuatro veces al día (`.github/workflows/swells.yml` y `herramientas/swells.py`) y los guarda en la entrega «mapas» del repositorio, que no hay que borrar; `servidor/swells.js` los sirve en `/api/swells`. GitHub para las tareas programadas si el repositorio pasa 60 días sin cambios: se reactivan en la pestaña Actions.
- `public/fichas.json`: si la playa es de arena, cantos o roca (de OpenStreetMap; lo escribe `herramientas/orillas.py`).
- Gente y localismo: lo opinan los surfistas en la ficha. `servidor/opiniones.js` los recibe en `/api/opiniones` y se guardan en `servidor/almacen.js`, una opinión por móvil y spot. En un secret spot propio no se pregunta, para no enviar dónde está.
- `public/campeonatos.json`: fechas de los campeonatos, puestas a mano. Hay que actualizarlas cuando la WSL o la ISA anuncien temporada o cambios.
- `public/fondos/`: fotos de la cabecera, el próximo campeonato, el buscador y el pie, recortadas y oscurecidas para que se lea el texto blanco. En la cabecera, `app.js` elige una según la luz y la altura de la ola. Son de la colección gratuita de Adobe Stock (379505575, 479629622, 509678628, 338796853, 360887748, 1875775915); su licencia no permite repartirlas como archivos sueltos.
- `servidor/paginas.js`: páginas para Google, una por playa (`/playas/malvarrosa`), una por provincia o país (`/playas/mexico`) y la lista (`/playas`), más `robots.txt` y `sitemap.xml`. Salen de `servidor/paginas.json`, que escribe `herramientas/paginas.py` a partir de `herramientas/paginas.txt` y `paginas-mas.txt`: para añadir una playa, pon una línea allí y ejecuta el guion. Si es una zona nueva, añade también su enlace en `#paises`, en `public/index.html`.
- `servidor/cuentas.js` y `public/cuenta.js`: usuarios con playas favoritas. Se entra con usuario y contraseña; si se olvida, se recupera con un enlace por correo o con un código. Los correos salen por SMTP del Gmail de Secret Surf (`servidor/correo.js`): hace falta el secreto `CORREO_CLAVE`, una contraseña de aplicación de Google, en el Worker `secret-surf`. Mientras no esté, o si Gmail la rechaza, la web no pide el correo. La contraseña no sale del navegador. Los datos están en un Durable Object con SQLite, en la UE, que Cloudflare crea al publicar. Solo hay usuarios en `secret-surf.pages.dev`; las direcciones de `workers.dev` mandan allí con las playas que tuviera guardadas.
- `public/privacidad.html`: página de privacidad. Si se guarda algún dato nuevo, cuéntalo ahí.
- Dirección de la web: solo está en el enlace `canonical` de `public/index.html`.
- `npm install` y `npm run dev` para probarla en local.
- Cloudflare publica cada cambio que llega a la rama de producción.
- Al cambiar algo en `public/`, sube el número `V` de `public/sw.js`; si no, los móviles que ya la usan seguirán viendo la versión anterior.

Datos: Open-Meteo (gratis para uso no comercial), ICATMAR e ICM-CSIC (CC BY 4.0), NOAA NDBC y GFS-Wave, Natural Earth (dominio público) y © colaboradores de OpenStreetMap (ODbL), OpenWaterAtlas (CC BY 4.0) y Wikidata (CC0).
