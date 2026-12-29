# Mar y olas

Web de previsión de surf, instalable en la pantalla de inicio. Sin compilación.

- `public/`: la web.
- `servidor/`: función de Cloudflare Workers que lee las boyas de ICATMAR (`/api/boya`).
- `npm install` y `npm run dev` para probarla en local.
- Cloudflare publica cada cambio que llega a la rama de producción.
- Al cambiar algo en `public/`, sube el número `V` de `public/sw.js`; si no, los móviles que ya la usan seguirán viendo la versión anterior.

Datos: Open-Meteo, ICATMAR / ICM-CSIC (CC BY 4.0) y OpenStreetMap (ODbL).
