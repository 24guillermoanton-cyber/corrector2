# CartaLab

App para iPhone de cartas Pokémon. Se instala desde Safari en la pantalla de inicio (no pasa por la App Store).

| Pestaña | Qué hace |
|---|---|
| **Gradear** | Fotos de la carta → nota PSA estimada, probabilidad de cada nota, defectos, a cuánto puede llegar y cuánto vale en cada nota |
| **Cartas** | Buscar por nombre o foto → precio de compra, enlace al sitio más barato, selector Raw / PSA 1-10 e idioma, gráfico y consejo de comprar o esperar |
| **Sellado** | Lo mismo con ETB, sobres, ultra premium, latas… más stock y aviso de restock de cualquier tienda |
| **Álbum** | Colecciones en 17 idiomas que se completan con tus propias fotos |

## Dos versiones

- **Dentro de Claude** (`claude/`): una página privada en la cuenta de Claude de quien la usa. Sin claves, sin servidor y sin coste añadido: la IA sale del plan de Claude. Los precios se renuevan una vez al día (Cardmarket no los publica más a menudo) y las ofertas de tiendas se buscan al pulsar el botón. Ver [más abajo](#la-versión-de-claude).
- **Con servidor propio** (`server/` + `public/`): lo que sigue. Comprueba stock y ofertas cada 5 minutos y manda avisos al iPhone, pero necesita claves y un servidor de pago.

## Publicarla con servidor (unos 20 minutos)

1. **Claves**
   - Claude: <https://console.anthropic.com> → API Keys. Necesaria para gradear, buscar por foto y el consejo con IA.
   - eBay: <https://developer.ebay.com> → crea una cuenta y unas claves de *Production*. eBay tarda alrededor de un día en aprobar la cuenta y puede pedirte resolver el aviso de «Marketplace account deletion» (elige que no guardas datos de usuarios). Necesaria para precios PSA y ofertas en vivo.
   - PokemonPriceTracker (opcional): <https://www.pokemonpricetracker.com>. Ventas PSA cerradas e historial.
2. **Render**: <https://dashboard.render.com> → *New → Blueprint* → este repositorio → en *Blueprint Path* escribe `cartas/render.yaml`. Te pedirá las claves y `APP_PASSWORD`, el código con el que entrarás tú.
3. **iPhone**: abre la dirección en Safari → Compartir → *Añadir a pantalla de inicio*. Ábrela desde el icono y activa los avisos en la campana (iOS 16.4 o posterior).

`render.yaml` usa planes de pago a propósito: el gratuito se duerme a los 15 minutos (no habría avisos) y su base de datos caduca a los 30 días (perderías el álbum).

## De dónde sale cada dato

| Dato | Fuente | Cada cuánto cambia |
|---|---|---|
| Catálogo e imágenes | TCGdex | Al salir colecciones |
| Valor de mercado de cartas | Cardmarket y TCGplayer, a través de TCGdex | Una vez al día |
| Precios de sellado | Ficheros públicos de Cardmarket | Una vez al día |
| Ofertas a la venta, raw y PSA | eBay | En vivo |
| Stock y precio de tiendas | La propia página de la tienda | Cada 5 minutos |
| Ventas PSA cerradas | PokemonPriceTracker (opcional) | Una vez al día |

La app consulta todo cada 5 minutos, pero las fuentes diarias no cambian hasta el día siguiente; cada ficha indica la fecha de sus datos.

- **eBay** permite 5.000 consultas al día. Hasta 13 artículos seguidos se revisan cada 5 minutos; con más, el intervalo se alarga solo.
- **Un anuncio dudoso no cuenta como mejor precio**: réplicas, lotes, «posible PSA 10», otro número o idioma se descartan; si el título no aclara el idioma, se avisa.
- **Tiendas**: funciona con las que publican stock en formato estándar (la mayoría de Shopify, WooCommerce y PrestaShop). Las que bloquean robots, como suele hacer Amazon, aparecen como «No se puede leer» y nunca generan avisos falsos.
- **El gradeo es una estimación.** Una foto no muestra arañazos finos ni marcas de presión.

## En local

```bash
npm install
cp .env.example .env   # rellena las claves que tengas
npm run dev            # http://localhost:3000
npm test
```

El modelo de IA se cambia con `CLAUDE_MODEL`.

## La versión de Claude

```bash
cd cartas/claude
node construir.mjs salida                  # Node 20 o posterior; catálogo, precios de hoy y código
node construir.mjs salida --solo-codigo    # solo el código
```

`salida/` es la página completa: se publica tal cual como artefacto. `datos/fichas.json.gz` guarda la ficha de Cardmarket de cada carta para no volver a pedir 35.000 páginas a TCGdex; cada ejecución solo pide las cartas nuevas. Una tarea diaria repite el proceso, sube los precios del día (`d/h/<día>-*.json` es el historial del gráfico) y revisa los avisos.

Correcciones a los datos de origen: TCGdex enlaza algunas cartas a la ficha de otra. `construir.mjs` las reparte cuando puede comprobarlo y, si no, las deja sin precio.
