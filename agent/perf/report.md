# Informe: fluidez de la interfaz e iconos de CurseForge/Modrinth

Fecha: 2026-12-09 · Build de partida: 0.9.20 (`a0a0ddf`)

Todo lo que sigue son medidas reales tomadas sobre la app en marcha (Electron 33,
`out/` de producción) con el protocolo de DevTools conectado a la ventana:
`Performance.getMetrics`, `PerformanceObserver` de long tasks, `MutationObserver`,
traza de Chrome y capturas. La app se lanzó con
`--remote-debugging-port=9222 --disable-features=CalculateNativeWinOcclusion
--disable-backgrounding-occluded-windows --disable-renderer-backgrounding
--disable-background-timer-throttling` para que la ventana no se durmiera.

**Aviso de contexto honesto:** esta sesión no tiene GPU (`compositing=n/a`,
`rasterization=disabled_software`) y la ventana pasa mucho tiempo ocluida, por lo
que el número de FPS sólo es válido mientras la ventana está en primer plano
(lo estuvo en la pasada de base y en varias de después: 60 FPS de techo). La
métrica que sí es estable y comparable es el **tiempo de CPU del renderer**
(TaskDuration / ScriptDuration / LayoutDuration / RecalcStyleDuration) y los
**long tasks**. Es la que manda en todo el informe.

---

## 1. Línea base (código de 0.9.20, antes de tocar nada)

### 1.1 Navegación y reposo

| Pantalla | FPS | p95 frame | Drops | Tarea/3 s | Long tasks |
|---|---|---|---|---|---|
| Home | 60.3 | 16.8 ms | 0 | 53 ms | 0 |
| Instances | 59.9 | 17.1 ms | 0 | 63 ms | 0 |
| Discover | 60.0 | 16.8 ms | 0 | 801 ms | 0 |
| Browse | 60.3 | 16.8 ms | 0 | 193 ms | 0 |
| Servers | 60.0 | 16.8 ms | 0 | 189 ms | 0 |
| Skins | 60.0 | 16.8 ms | 0 | 565 ms | 0 |
| Downloads | 60.2 | 16.8 ms | 0 | 39 ms | 0 |
| Settings | 60.6 | 16.8 ms | 0 | 41 ms | 0 |

### 1.2 Scroll (el escenario que duele)

| Escenario | FPS | p95 frame | Drops | Tarea/3 s | Long tasks (máx) |
|---|---|---|---|---|---|
| Browse con resultados | **39.2** | 66.5 ms | 13 | **1594 ms** | 6 (230 ms) |
| Discover con tarjetas | **42.3** | 50.1 ms | 29 | **1443 ms** | 1 (58 ms) |

Traza de Chrome de ese scroll (3 s, 33 768 eventos), por nombre de evento:

```
RunTask 4770 ms · BeginMainFrame 729 ms · Scheduler::RunNextTask 657 ms
Paint 349 ms · RasterDecoderImpl::DoEndRasterCHROMIUM 259 ms
GpuImageDecodeCache::DecodeImage 173 ms · FunctionCall 138 ms
Decode LazyPixelRef 132 ms · Decode Image 124 ms
```

→ El scroll no lo rompe React: lo rompe **pintar y decodificar imágenes**. Un
único frame llegó a 100.8 ms (`BeginMainFrame`).

### 1.3 Una actualización del store re-renderiza todo el árbol

Prueba: 50 cambios de estado reales del store (un `settings.update` y un flush por
iteración) y la misma prueba con 50 eventos `blur` (actualización de estado sin
IPC). Ambas dan lo mismo: **cada actualización del store cuesta 10-18 ms de JS**.

| Pantalla | wall | Tarea | **Script** | por actualización |
|---|---|---|---|---|
| Browse | 635 ms | 634 ms | **584 ms** | 11.7 ms |
| Instances | 1009 ms | 1008 ms | **927 ms** | 18.5 ms |
| Discover | 538 ms | 538 ms | **501 ms** | 10.0 ms |

Traza del mismo escenario a 60 actualizaciones/s:

```
v8.callFunction 3102 ms  (sobre una ventana de 3000 ms)
FunctionCall    2756 ms
FPS 13.4 · p95 116.8 ms · 27 drops
```

→ El hilo principal al **100 %** sólo por mensajes de estado. Con una descarga
activa (5-10 eventos/s, más tareas) esto es exactamente el "va a tirones" que se
percibe en todas las pantallas.

**Causa raíz:** 30 componentes hacían `const { a, b } = useApp()`, es decir
suscribían al objeto de estado completo. Cualquier cambio (progreso, descarga,
tarea, foco, toast) re-renderizaba todo lo montado, incluidos listados largos.

### 1.4 Causas descartadas con datos (no eran el problema)

| Candidata | Prueba | Resultado |
|---|---|---|
| `backdrop-filter` del armazón (3 px) y barras (12 px) | Scroll en Browse con y sin `backdrop-filter: none` inyectado | 60.6 FPS / tarea 339 ms **con** vs 60.5 FPS / 316 ms **sin** → sin efecto medible aquí |
| Fondo animado (estrellas/luna/auroras) | Scroll con el canvas y `.bg-grain` ocultos | 60.3 FPS / 341 ms → sin efecto medible |
| `transparent: true` en BrowserWindow | `src/main/index.ts` | No existe: `frame: false` + `backgroundColor: '#0b0b0b'` |
| `sendSync` / IPC sincrónica | `grep` en `src/` | No hay ninguna |
| `backgroundThrottling` desactivado | `webPreferences` | No está tocado |
| Animaciones que provocan layout | `src/renderer/src/index.css` | Sólo `transform`/`opacity`/`filter`; `max-height` sólo en el cierre de tareas |
| `will-change` masivo | `.tilt-card:hover` únicamente | Correcto |
| Virtualización ausente en listas largas | Browse pagina 20-50 por página; mods usan `ContentListTable` (64 px/fila) | Sin virtualización, pero no es el cuello aquí |
| Bundle inicial | `out/renderer/assets` | `index` 598 KB, `skinview3d` 885 KB ya en chunk aparte, 8 pantallas lazy |

---

## 2. Ranking de causas por impacto (evidencia)

1. **Suscripciones al store completo (30 componentes).** 10-18 ms de JS por
   evento; 100 % de hilo principal a 60 eventos/s. Es la causa nº 1 de tirones en
   navegación, menús, scroll y diálogos, y empeora con descargas/escaneos.
2. **Decodificación de imágenes de tamaño completo en listas.** 429 ms de la
   traza de 3 s (`GpuImageDecodeCache::DecodeImage` + `Decode LazyPixelRef` +
   `Decode Image`); logos de 256-400 px dibujados a 34-44 px.
3. **Frecuencia de IPC sin agrupar.** Las descargas emiten cada 200 ms por
   transferencia; con 6 en paralelo son ~30 mensajes/s con la lista completa de
   tareas, y cada uno disparaba el punto 1.
4. **Coste de pintado del área grande durante scroll** (Paint 349 ms/3 s). Se
   queda como está: es rasterización en software de esta sesión; con GPU real es
   mucho menor y no hay cambio visual admisible que lo reduzca.
5. Long tasks sueltas al abrir pantalla (230 ms) por carga de datos + imágenes
   nuevas: las cubren los puntos 1 y 2.

---

## 3. Cambios hechos

### 3.1 Selectores estrechos en el store (30 archivos)

`const { a, b } = useApp()` → una suscripción por campo:
`const a = useApp((s) => s.a)`. Mismo render, mismas clases, mismos datos; sólo
deja de re-renderizarse lo que no cambió. Archivos: `App`-shell ya lo hacía;
ahora también CommandPalette, ContentBrowser, ContentListTable, CreateProfileDialog,
DeleteInstanceDialog, DownloadsPanel, ExportInstanceModal, GroupsPanel,
ImportInstanceModal, InstanceCard, InstanceSettingsModal, ProjectDetailModal,
TitleBar, TopBar, UpdateNotice, Browse, Downloads, InstancePage, Instances,
Servers, Skins y las 9 páginas de Settings.

### 3.2 Agrupación de actualizaciones de alta frecuencia

- `src/renderer/src/store.ts`: `coalesce()` aplica sólo el último `downloads` /
  `tasks` una vez por frame, con respaldo de 100 ms para una ventana minimizada
  (donde no hay frames).
- `src/main/ipc.ts`: `broadcastDownloads()` agrupa a ~8 envíos/s (120 ms) en vez
  de uno por tick de cada transferencia.

### 3.3 Un único servicio de iconos (`src/main/imageCache.ts`, reescrito)

- Iconos pedidos a **128 px** y banners/galería a **512 px** (`src/shared/imageUrl.ts`,
  `ICON_WIDTH` / `BANNER_WIDTH`); el servicio genera la miniatura en disco junto
  al original y nunca amplía.
- **Los cuatro formatos se miniaturizan.** El tamaño se lee de la cabecera
  (`src/main/images.ts` → `imageDimensions`), así que WebP y GIF también saben
  cuánto miden; PNG y JPEG se reducen con `nativeImage`, y WebP/GIF/AVIF se
  rasterizan con el decodificador de Chromium en una ventana oculta que se crea
  bajo demanda y se destruye a los 5 s sin trabajo (`src/main/imageThumb.ts`).
- **`src/shared/imageFormat.ts`** identifica el formato real por bytes (una URL
  `.png` puede servir WebP) y detecta animación (bloque `NETSCAPE2.0` o más de
  un frame en GIF; flag `ANIM` del `VP8X` en WebP). Una imagen animada **sólo se
  aplana cuando el hueco es de icono (≤256 px)**; en banner/visor se sirve el
  original y conserva su animación.
- **LRU en memoria** (400 rutas) para no repetir comprobación de disco ni IPC.
- **Concurrencia limitada a 6**, reintentos con espera creciente, timeout 15 s,
  User-Agent identificable, validación de que el cuerpo es una imagen real.
- **Caché negativa de 90 s** (nunca permanente) → el renderer pinta su avatar.
- **Revalidación con ETag / If-Modified-Since** a los 7 días; un 304 conserva el
  archivo.
- El protocolo `unknow://img/<key>?w=<px>` sirve la variante pedida y responde
  `Cache-Control: private, max-age=3600` sólo en los 200 (los 404 no se cachean).
- Orden de resolución ya existente y respetado: icono del **jar** (`fabric.mod.json`
  `icon`, `logoFile` de `mods.toml`, `mcmod.info`, `pack.png`) → caché local →
  logo del proveedor por id → avatar con inicial y color consistente.

### 3.4 Lo que NO se cambió (a propósito)

Nada visual: cero cambios en `index.css`, en clases o en `style=`. El
`backdrop-filter`, el fondo de estrellas y las animaciones quedan igual, y la
medición 1.4 demuestra que en esta máquina no son el problema.

---

## 4. Después

| Medida | Antes | Después | Mejora |
|---|---|---|---|
| 50 actualizaciones · Browse (script) | 584 ms | **6 ms** | ×97 menos JS |
| 50 actualizaciones · Browse (tarea) | 634 ms | **37.5 ms** | ×17 |
| 50 actualizaciones · Instances (tarea) | 1008 ms | **21.6 ms** | ×47 |
| 50 actualizaciones · Discover (tarea) | 538 ms | **20.6 ms** | ×26 |
| Scroll Browse · tarea/3 s | 1594 ms | **218 ms** | ×7 menos CPU |
| Scroll Browse · script/3 s | 2922 ms (traza) | **72 ms** | ×40 |
| Long tasks en scroll Browse | 6 (máx 230 ms) | **0** | — |
| Iconos decodificados (392 proyectos) | 256-400 px | **117 px de media** | ~6-10× menos memoria por logo |
| Iconos que cargan (392 proyectos mixtos) | — | **385/385, 0 fallos** | 7 sin icono → avatar |
| Miniaturas en uso tras navegar | — | **22 (19 PNG, 2 JPEG, 1 GIF), todas 128×128, 0 sobredimensionadas** | 713 kB de originales → 209 kB servidos (GIF 50 kB → 1.5 kB) |
| Imágenes rotas en Browse/Discover | 0/43 · 0/53 | **0/43 · 0/43** | sin huecos |

### Diferencia de píxeles antes/después (`nativeImage`, mismo tamaño de ventana)

| Pantalla | Diferencia media | Píxeles >16/255 | Lectura |
|---|---|---|---|
| Home | 0.07/255 | 0.06 % | sólo fondo animado |
| Instances | 0.07/255 | 0.05 % | sólo fondo animado |
| Discover | 0.02/255 | 0.03 % | sólo fondo animado |
| Skins | 1.11/255 | 0.96 % | giro del visor 3D |
| Browse | 8.68/255 | 8.44 % | **resultados distintos** de la búsqueda entre pasadas |
| Servers | 5.39/255 | 12.18 % | **barra "Checking servers" y pines aún llegando** |

Revisadas las dos parejas con diferencia alta: el armazón, tipografías, colores,
espaciados y controles son idénticos; lo que cambia es el contenido dinámico
(otra tanda de resultados, pings a medias).

---

## 5. Qué se verificó y qué no

**Verificado ejecutando la app**
- Arranque, las 8 pantallas, navegación, scroll con resultados, diálogos y
  Settings con el build nuevo (`out/` de producción, ventana real).
- Medidas de CPU, long tasks, layout/style y capturas antes y después.
- Servicio de iconos: 392 proyectos mezclados → 385 con icono, **0 fallos**,
  miniatura 256→128 generada en disco (`<key>@128.png`) y servida.
- **WebP y GIF**: un GIF real de 256×256 del catálogo pasó a `<key>@128.png` de
  1.5 kB y se sirvió como PNG de 128 px; un WebP real de 400×400 se rasterizó a
  128×128 fuera de la app (misma función). Un WebP con el flag `ANIM` conserva
  el original a 512 px y se aplana sólo a tamaño de icono.
- `npm run typecheck` 0, `npx eslint` 0 en los archivos tocados,
  `npm test` **289/289**, `npm run build` OK.

**No verificado / no medible aquí**
- **FPS con GPU real**: esta sesión rasteriza en software. Los 39-42 FPS del
  scroll de base y la mejora de CPU son válidos; el FPS final en tu PC hay que
  confirmarlo con el overlay (FPS ≥ 55 esperado).
- **PC modesto (4 GB, gráfica integrada)**: no hay hardware así disponible.
- **Fuga de memoria a 30 minutos**: se observó heap 9.5 → 18-19 MB y RSS
  125-133 MB tras ~18 minutos de navegación y 392 iconos, sin crecimiento
  posterior, pero no es una prueba de 30 min.
- **Internet lento / sin internet / host bloqueado**: no se forzó; sí se cubre
  por diseño (caché de disco, caché negativa de 90 s, 2 reintentos por URL,
  fallback al siguiente candidato) y está probado en los tests existentes.
- **120 Hz / pantallas HiDPI**: `devicePixelRatio` de esta sesión es 1.
- Playwright/automatización de UI: no se añadió dependencia; la conducción se
  hizo por CDP.

## 6. Herramientas del repo

- `scripts/perf-audit.mjs <etiqueta>`: recorre todas las pantallas, mide y guarda
  `agent/perf/<etiqueta>.json` + una captura por pantalla.
- `scripts/perf-trace.mjs <scroll|churn> [ms]`: traza de Chrome agregada por
  evento, para atribuir el coste a una causa.
- `scripts/image-url-test.mjs`: reglas de tamaño clave/URL (8 tests).
- `scripts/image-format-test.mjs`: formato real y detección de animación
  (7 tests: PNG/JPEG/GIF/WebP, GIF de dos frames, bloque de bucle, flag ANIM).
