<p align="center">
  <img src="logos/logo_transparent.png" width="112" alt="Unknow Launcher" />
</p>

<h1 align="center">Unknow Launcher</h1>

<p align="center">
  Un launcher de Minecraft: Java Edition para Windows limpio y sin anuncios: instancias, loaders, contenido de
  CurseForge y Modrinth, servidores, skins y actualizaciones automáticas en una sola interfaz oscura.
</p>

<p align="center">
  <a href="https://github.com/friendlyssmp-blip/Unknow-Launcher/releases/latest"><img src="https://img.shields.io/github/v/release/friendlyssmp-blip/Unknow-Launcher?style=flat-square&label=versi%C3%B3n&color=e7c07b" alt="Última versión" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/github/license/friendlyssmp-blip/Unknow-Launcher?style=flat-square&color=e7c07b" alt="Licencia MIT" /></a>
  <img src="https://img.shields.io/badge/plataforma-Windows%2010%2F11-0078d4?style=flat-square" alt="Windows 10 y 11" />
  <a href="https://github.com/friendlyssmp-blip/Unknow-Launcher/releases"><img src="https://img.shields.io/github/downloads/friendlyssmp-blip/Unknow-Launcher/total?style=flat-square&label=descargas&color=e7c07b" alt="Descargas" /></a>
</p>

<p align="center">
  <a href="#instalación">Descargar</a> ·
  <a href="#capturas">Capturas</a> ·
  <a href="#funciones">Funciones</a> ·
  <a href="#compilar-desde-el-código">Compilar</a> ·
  <a href="#preguntas-frecuentes">Preguntas frecuentes</a> ·
  <a href="README.md">English</a>
</p>

---

Unknow Launcher gestiona instalaciones de Minecraft como una aplicación de escritorio: carpetas por instancia,
cola de descargas real, builds de loaders resueltas desde los metadatos oficiales y contenido de CurseForge y
Modrinth. Todo se guarda en tu equipo; no hay cuentas propias, ni analíticas, ni software incluido.

## Capturas

Todas las capturas usan un perfil de demostración con instancias, servidores y mods de ejemplo. Para
actualizarlas, sigue la guía de [`docs/screenshots/README.md`](docs/screenshots/README.md).

<p align="center">
  <img src="docs/screenshots/home.png" width="440" alt="Inicio" />
  <img src="docs/screenshots/instances.png" width="440" alt="Mis instancias" />
</p>
<p align="center"><sub><b>Inicio</b> — continuar jugando, estadísticas, modpacks y noticias · <b>Mis instancias</b> — grupos, filtros y tarjetas</sub></p>

<p align="center">
  <img src="docs/screenshots/groups.png" width="440" alt="Panel de grupos" />
  <img src="docs/screenshots/discover.png" width="440" alt="Descubrir" />
</p>
<p align="center"><sub><b>Grupos</b> — colores, emoji, banners y miembros · <b>Descubrir</b> — filas seleccionadas de CurseForge y Modrinth</sub></p>

<p align="center">
  <img src="docs/screenshots/browse.png" width="440" alt="Explorar" />
  <img src="docs/screenshots/servers.png" width="440" alt="Servidores" />
</p>
<p align="center"><sub><b>Explorar</b> — búsqueda en ambos proveedores · <b>Servidores</b> — lista guardada, ping en vivo y servidores destacados</sub></p>

<p align="center">
  <img src="docs/screenshots/skins.png" width="440" alt="Skins" />
  <img src="docs/screenshots/settings.png" width="440" alt="Ajustes" />
</p>
<p align="center"><sub><b>Skins</b> — vista 3D, capas y biblioteca · <b>Ajustes</b> — apariencia, Java, descargas y actualizaciones</sub></p>

## Funciones

### Instancias

- Crea instancias para cualquier versión release, snapshot o legacy, con grupo e icono opcionales.
- Duplica, renombra, cambia de grupo, repara, exporta y elimina; el diálogo de borrado muestra espacio en disco,
  mods, mundos y copias de seguridad, y permite borrar también esas copias. Cada instancia mantiene su carpeta en
  `instances/<nombre>` (las colisiones reciben ` (2)`, ` (3)`). Al renombrar se mueve la carpeta, y las carpetas
  con el id antiguo se migran al arrancar.
- Ajustes por instancia: ruta de Java, RAM mínima/máxima con memoria recomendada automática, argumentos JVM,
  resolución, pantalla completa, variables de entorno, comandos antes y después del lanzamiento y servidor
  auto-join.
- Cambia después la versión de Minecraft y el loader; Fabric alterna solo entre su rama moderna y Legacy según
  la versión.
- Las tarjetas muestran loader, versión, tiempo jugado, última partida y estado en vivo; vistas de lista y
  cuadrícula, búsqueda, orden y filtros rápidos por grupo.
- Importa **By code** o **By file**: un código, un zip de CurseForge, un `.mrpack` de Modrinth, una instancia
  de Prism/MultiMC o una instancia exportada de Unknow, siempre tras una vista previa y nunca sobre una
  instancia existente.
- Exporta de dos maneras — **Export with code** y **Export as .zip or .mrpack** — ambas con la misma
  pantalla de contenido: mods, resource packs, shaders, data packs, configs, opciones y, en archivos, mundos.
  Los datos del launcher siempre viajan, y los pasos dicen **Choose · Content · Code** o **Choose · Content ·
  Format · Download**. El pie mantiene Back, Continue y el contador visibles mientras solo se mueve el cuerpo.
- Usa un código corto si GitHub está conectado y uno largo si no, y una caducidad opcional de 7 días borra el
  gist. La exportación nunca ofrece un enlace directo.
- Las exportaciones muestran progreso real con Cancel en el diálogo y en la tarjeta de Tasks; el resultado
  lista lo escrito y lo omitido, y el archivo se puede guardar donde elijas.

### Loaders

| Loader       | Cómo se instala                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| **Vanilla**  | Manifiesto de Mojang: jar del cliente, librerías, nativos y assets con verificación SHA1.               |
| **Fabric**   | Meta de Fabric. Minecraft 1.13.2 y anteriores usan la rama Legacy automáticamente; la interfaz siempre dice Fabric. |
| **Forge**    | Instalador de Forge descargado del Maven oficial (`maven.minecraftforge.net`) y ejecutado sin interfaz. |
| **NeoForge** | Metadatos e instalador de NeoForge, incluidas pre-releases cuando no hay build estable.                 |
| **Quilt**    | Meta de Quilt, más Quilted Fabric API y Mod Menu en el set inicial.                                     |

- Las builds se resuelven para la versión exacta de Minecraft, incluido el esquema de calendario de 2026 (`26.1`,
  `26.2`, `26.3`). Cada consulta registra en `launcher.log` la URL usada y cuántas builds coincidieron.
- Si un loader no tiene build para la versión elegida, el diálogo lo indica antes de crear la instancia y sugiere
  una alternativa en lugar de generar una instalación rota.
- **OptiFine no es un loader compatible.** El launcher no ejecuta el instalador de OptiFine; cuando la versión lo
  permite, añade el jar de OptiFine a la carpeta `mods` de una instancia Forge manualmente.

### Mods iniciales

Las instancias de la familia Fabric reciben los mods que su versión realmente soporta, instalados desde Modrinth
después del loader:

- Fabric 1.17+: Fabric API, Mod Menu y Sodium.
- Fabric 1.14–1.16: Fabric API y Mod Menu.
- Fabric Legacy (1.13.2 y anteriores): solo Legacy Fabric API, porque Mod Menu y Sodium no existen ahí.
- Quilt: Quilted Fabric API y Mod Menu.

Las instalaciones de modpacks omiten el set inicial para no sobrescribir las versiones del pack. Un mod inicial
que falle nunca bloquea la creación de la instancia: aparece como omitido en el progreso y en el log.

### Descubrir y Explorar

- Una búsqueda en CurseForge y Modrinth a la vez, o en cada proveedor por separado, para mods, modpacks,
  resource packs, shaders, data packs y mundos.
- Marcas oficiales de los proveedores en los resultados, en el selector y en el detalle del proyecto.
- Descubrir muestra filas seleccionadas por tipo de contenido que siguen los filtros de versión y loader.
- Explorar rellena la versión y el loader de la instancia de destino y muestra filtros eliminables.
- Detalle de proyecto con galería, descripción, enlaces, dependencias y una pestaña Files simplificada: solo
  releases por defecto, interruptor **Show beta / alpha**, una sección colapsable por versión de Minecraft con
  chips de loader, el archivo **Latest compatible** arriba y el resto tras **Show all**.
- **Install** elige el archivo más nuevo compatible con la versión y el loader de la instancia de destino,
  resuelve las dependencias obligatorias, las descarga en la cola compartida y muestra el progreso por archivo.
  Si no hay instancia seleccionada, aparece un selector rápido en lugar de fallar.
- Los archivos instalados se pueden activar/desactivar (`.jar.disabled`), actualizar, actualizar en lote, borrar
  y comprobar si hay versiones nuevas. Los mods y resource packs incluso se pueden aplicar a una partida en
  ejecución mediante el agente propio del launcher; si no, el cambio espera al siguiente arranque.
- La lista de mods pone **Updates available** arriba con su propio encabezado y el resto en orden alfabético, con
  filtros **All / Updates / Local**. Las acciones de cada fila (actualizar, activar, detalles, mostrar en la
  carpeta, copiar el nombre del archivo, borrar) están en el clic derecho; no hay menú de desbordamiento.
- **Mod Manager** es un solo panel para todas las acciones de mods, con pestañas **Overview / Updates / Clean /
  Compatibility / Modpack** que leen el mismo análisis, así que la lista, los contadores, la barra de salud y cada
  pestaña siempre coinciden. Cada revisión muestra chips `7.2.7 → 7.2.8`, iconos reales y un resumen con
  deshacer, y **Fix everything safe** aplica solo actualizaciones compatibles y duplicados exactos.
- Las actualizaciones se deciden por identidad de build (`versionId`/SHA-1), nunca comparando nombres de
  versión, y los duplicados por el id del mod dentro del jar más su loader, así que un mod identificado por
  CurseForge y por Modrinth sigue siendo uno. Un `.jar.disabled` junto a su jar activo se muestra como copia
  deshabilitada y nunca se borra como duplicado.
- Un reemplazo descarga en `.unknow-tmp/`, comprueba tamaño, SHA-1 y id del mod, mueve el jar viejo a la
  papelera, renombra el nuevo y verifica la carpeta al terminar. Un resto también se reporta, y Undo mantiene el
  archivo en la papelera cuando no puede restaurarlo.
- Los iconos de los mods salen del `icon` del propio jar (cualquier tamaño), luego de las rutas de assets
  habituales, después del logo online del proyecto y solo al final de una letra generada. Los logos remotos los
  descarga el proceso principal, se cachean en disco y se sirven desde `unknow://`, así que un CDN lento nunca
  deja una imagen rota en la cuadrícula.
- Las instancias Vanilla solo aceptan resource packs, data packs y mundos. Los mods y shaders se ocultan en la
  interfaz y el proceso principal los rechaza con un mensaje claro que sugiere Fabric, Forge, NeoForge o Quilt.
- La instalación de modpacks entiende `manifest.json` de CurseForge, `.mrpack` de Modrinth y packs de
  Prism/MultiMC, con overrides, descargas por archivo y un resumen de fallos.

### Servidores

- Lista guardada con nombre, dirección e instancia opcional, más un Server List Ping en vivo con MOTD, jugadores,
  latencia y favicon.
- Añadir, eliminar y **Join** con un clic: el launcher configura el auto-join de la instancia, abre el juego y
  conecta a ese servidor.
- **Explorar** una lista seleccionada de redes públicas con categorías, filtros de versión, jugadores en vivo y
  **Add to list**.
- Si falta el favicon se usa un resolvedor público y luego un glifo neutro, así ninguna tarjeta se rompe.

### Skins

- Vista previa 3D con `skinview3d`, animación de caminar/reposo, rotación que puedes pausar y la capa equipada en
  la espalda del personaje.
- Cambia entre modelos Classic y Slim; la vista se actualiza sin reconstruirse, así que la rotación no se reinicia.
- Aplica una skin a una cuenta Microsoft eligiendo un archivo o una entrada de la biblioteca, sin confirmación.
  Un aviso indica el resultado y ofrece **Undo**.
- Toda skin se valida y normaliza antes de guardarse o subirse: las hojas legacy 64×32 pasan a 64×64 con brazos y
  piernas espejados, las HD se reducen sin suavizado y el resultado siempre es un PNG RGBA de 64×64 por debajo
  del límite de 24 KB. **Download skin** exporta exactamente ese archivo.
- Biblioteca de skins con nombre (guardar, renombrar, eliminar) compartida entre cuentas Microsoft, más skins
  offline por cuenta.
- Las cuentas offline reciben su skin mediante un resource pack que el launcher aplica en cada arranque, y sus
  avatares usan la misma textura.

### Cuentas

- Inicio de sesión Microsoft/Xbox con el flujo de dispositivo OAuth: el launcher muestra un código, abre la
  página de Microsoft y espera la cadena Xbox Live → XSTS → Minecraft. La contraseña nunca llega al launcher.
- Varias cuentas, renovación automática del token antes de lanzar y cambio de cuenta.
- Cuentas offline para LAN, claramente marcadas como offline y con sus propias skins.
- Las cabezas en Ajustes y en la barra lateral usan la textura real de la skin.

### Grupos

- Panel **Groups** para crear grupos con nombre, color, emoji/iniciales y banner animado opcional.
- Asigna cualquier instancia a uno o varios grupos con checkboxes, busca dentro del panel, reordena con las
  flechas y elimina un grupo sin tocar sus instancias.
- Mis instancias muestra secciones de grupo colapsables con contador, una fila de chips para filtrar por grupo y
  la búsqueda y el orden habituales. Las instancias que pertenecen a varios grupos aparecen en cada uno.
- Los grupos de texto de versiones anteriores se migran a grupos reales al arrancar.

### Apariencia y animaciones

- Color de acento, tres temas oscuros (Dark, Midnight, Graphite), densidad compacta y un interruptor global de
  animaciones.
- Los iconos de instancia, los banners de instancia y los banners de grupo aceptan PNG, JPG, GIF animado y WebP
  animado de hasta 12 MB, validados en el proceso principal (formato, dimensiones, animación).
- **Animation mode** en Ajustes → Apariencia: reproducir todo, solo al pasar el cursor o mantener los banners
  estáticos. Las imágenes animadas también se pausan cuando la ventana pierde el foco.
- Los iconos de ventana, barra de tareas, menú Inicio e instalador son siempre estáticos.

### Java, memoria y descargas

- Detecta Java desde `JAVA_HOME`, `PATH`, el registro de Windows, Program Files, Adoptium, Microsoft, Zulu,
  BellSoft, Corretto y la carpeta de runtimes del launcher.
- Lee el requisito `javaVersion` de Mojang y verifica la versión mayor correcta (8, 17, 21 o 25).
- Descarga JRE de Eclipse Temurin en `%APPDATA%\UnknowLauncher\java` cuando no hay un runtime compatible.
- Ruta de Java global y anulaciones por instancia.
- Cola de descargas con paralelismo configurable (1–10, por defecto 3), reintentos, reanudación de archivos
  interrumpidos, progreso por tarea y un panel de descargas.
- RAM recomendada según la memoria del sistema y la cantidad de mods de la instancia.

### Logs, mundos, capturas y copias de seguridad

- Log en vivo por instancia con acciones de copiar y limpiar, y la ruta del crash report más reciente cuando el
  juego termina de forma inesperada. Las instancias caídas muestran un aviso con los pasos habituales (revisar
  logs, ejecutar Repair files).
- Pestaña **Worlds** con tamaño y última partida, copia de seguridad y borrado del mundo.
- Pestaña **Screenshots** con vista previa, mostrar en la carpeta y borrar.
- Copias zip de instancias con rotación (`maxBackups`), copia automática antes de una reparación y restauración
  desde la página de la instancia.

### Actualizaciones

- El launcher empaquetado comprueba GitHub Releases al arrancar y en el intervalo configurado, muestra las notas
  de la versión y descarga las actualizaciones con progreso. **Restart & Install** las aplica; la instalación
  automática se puede activar.
- Cada release incluye un único `Unknow-Launcher-<versión>-Setup.exe` y `latest.yml`. Ese mismo instalador
  instala, actualiza y repara el launcher, pregunta antes de sustituir otra versión y nunca cierra un Minecraft en
  ejecución.
- Las comprobaciones no usan claves de API y solo hablan con GitHub.

### Extras

- Paleta de comandos con `Ctrl+K`, y `Alt+←` / `Alt+→` para atrás y adelante.
- Bandeja del sistema con instancias recientes, mostrar ventana, abrir carpeta de datos y salir.
- Discord Rich Presence, activado por defecto y con un solo interruptor en Ajustes → General: la sección
  en la que estás, el juego con su versión de Minecraft y su loader, y las instalaciones en curso con
  progreso real. Espera en silencio si Discord está cerrado y se reconecta solo.
- Avisos (toasts), esqueletos, estados vacíos y mensajes de error en lugar de fallos silenciosos.
- Interfaz solo en inglés, con todos los datos guardados localmente.

## Instalación

1. Abre la [última release](https://github.com/friendlyssmp-blip/Unknow-Launcher/releases/latest).
2. Descarga `Unknow-Launcher-<versión>-Setup.exe` y ejecútalo. El instalador es por usuario y no requiere
   permisos de administrador.
3. Abre **Unknow Launcher** desde el menú Inicio o el acceso directo del escritorio. Las instalaciones se
   actualizan solas.
4. ¿Ya lo tienes instalado? Ejecuta el `Setup.exe` más nuevo: pregunta antes de actualizar, ofrece Repair para la
   misma versión y avisa antes de un downgrade. Solo se sustituyen archivos del launcher; tus instancias no se
   tocan.

Desinstalar conserva tus datos en `%APPDATA%\UnknowLauncher` salvo que los borres, así que reinstalar recupera
todas las instancias.

## Primeros pasos

1. **Añade una cuenta.** Ajustes → Cuentas → *Add Microsoft account* (inicio por código de dispositivo) o
   *Add offline account* para juego local.
2. **Crea una instancia.** Elige versión de Minecraft y loader; el launcher instala el loader, descarga los
   archivos del juego y añade los mods iniciales de ese loader.
3. **Instala contenido.** Abre la instancia → Content → Browse, o usa Descubrir/Explorar; los archivos
   compatibles y las dependencias se resuelven solos.
4. **Pulsa Play.** Java se detecta o se descarga automáticamente y el juego arranca con el classpath y los
   argumentos correctos.
5. **Únete a un servidor.** Servidores → Explorar para la lista destacada, o añade el tuyo y usa *Join*.

## Requisitos

| Requisito   | Detalles                                                                 |
| ----------- | ------------------------------------------------------------------------ |
| Sistema     | Windows 10 u 11 (x64). Las builds publicadas son solo para Windows.      |
| Runtime     | Ninguno. El instalador incluye Electron y el launcher gestiona Java.     |
| Cuenta      | Cuenta Microsoft con Minecraft: Java Edition para juego online; las cuentas offline sirven para juego local. |
| Disco       | Unos 350 MB por versión de Minecraft instalada, más mods y mundos.       |
| Desarrollo  | Node.js 20+ y npm 10+ (ver abajo).                                       |

## Compilar desde el código

```bash
git clone https://github.com/friendlyssmp-blip/Unknow-Launcher.git
cd Unknow-Launcher
npm install
cp .env.example .env   # opcional, solo para las variables de abajo
npm run dev
```

| Comando             | Qué hace                                                        |
| ------------------- | --------------------------------------------------------------- |
| `npm run dev`       | Electron + Vite con recarga en caliente.                        |
| `npm run typecheck` | TypeScript para los proyectos main, preload y renderer.         |
| `npm run build`     | Typecheck más el bundle de producción en `out/`.                |
| `npm run dist`      | Build más el instalador NSIS de Windows en `dist/`.             |
| `npm run lint`      | ESLint sobre el repositorio.                                    |
| `npm run format`    | Prettier.                                                       |
| `npm run icons`     | Regenera los logos de la UI y el icono de la app desde `logos/`. |
| `npm run provider-icons` | Copia los SVG de CurseForge/Modrinth que usa el renderer.  |
| `npm run release`   | Sube versión, compila, hace commit, etiqueta y publica (ver abajo). |

### Variables de entorno

| Variable            | Obligatoria | Uso                                                          |
| ------------------- | ----------- | ------------------------------------------------------------ |
| `MS_CLIENT_ID`      | No          | Anulación de desarrollo del client ID público de Microsoft.  |
| `DISCORD_CLIENT_ID` | No          | Sustituye el ID de aplicación de Discord incluido en la build. |

`.env` está en `.gitignore`. Las builds de release incluyen un client ID público de Microsoft en
[`src/shared/msClientId.ts`](src/shared/msClientId.ts), así que los jugadores nunca crean una app de Azure ni
pegan un ID. Los mantenedores pueden sustituir esa constante por su propio registro (public client flows
habilitado, permiso delegado `XboxLive.signin`); `MS_CLIENT_ID` tiene prioridad cuando no está vacío.

### CurseForge y Modrinth

Las peticiones a CurseForge pasan por el proxy comunitario `https://reimagined-cf-proxy.onrender.com/api/cf`; el
launcher nunca guarda, lee ni envía una clave de API de CurseForge. Modrinth usa la API oficial
`api.modrinth.com/v2` con un User-Agent descriptivo. Si el proxy gratuito está dormido o limitado, **Both** cae a
Modrinth tras un tiempo de espera y muestra un aviso.

### Publicar releases

```bash
npm run release patch    # o: minor / major
```

El script sube la versión de `package.json`, valida los tipos, compila, empaqueta el instalador NSIS y
`latest.yml`, hace commit, etiqueta `vX.Y.Z`, empuja y publica la GitHub Release (con la CLI `gh` autenticada o
`GH_TOKEN`).

Basta con empujar un tag para que la CI haga lo mismo: `.github/workflows/release.yml` compila el instalador, su
blockmap y `latest.yml` en `windows-latest` y los publica con el token del repositorio.

### Estructura del proyecto

```
src/
  main/        Proceso principal de Electron: ventanas, bandeja, IPC, instancias, loaders,
               Java, lanzamiento del juego, autenticación, proveedores, servidores, skins, grupos, agente y actualizador
  preload/     API con contextBridge (contextIsolation activo, nodeIntegration desactivado)
  renderer/    Interfaz React: páginas, componentes, sistema de diseño, store de Zustand y assets de marca
  shared/      Tipos, valores por defecto, utilidades de versiones y el contrato IPC tipado
scripts/       Generación de iconos, assets de proveedores y helper de release
agent/         Código y script de build del agente del juego para aplicar cambios en vivo
build/         Iconos generados que usa electron-builder
docs/          Imágenes de marca y capturas de la interfaz
logos/         Logos fuente (marca, wordmark y marcas de proveedores)
```

### Dónde se guardan los datos

```
%APPDATA%\UnknowLauncher\
  settings.json   accounts.json   instances.json   groups.json
  content.json    servers.json    skins.json
  instances/<nombre>/   mods, resourcepacks, shaderpacks, datapacks, saves, screenshots, logs, config
  minecraft/      versions, libraries, assets (archivos compartidos del juego)
  java/           runtimes Temurin descargados
  skins/          skins offline y el resource pack generado
  backups/        copias de seguridad de instancias
  cache/          manifiestos y descargas temporales
  logs/launcher.log
```

## Preguntas frecuentes

**El inicio de sesión de Microsoft dice que no está configurado.** Esa build no incluye un client ID. Define
`MS_CLIENT_ID` en `.env` para desarrollo, o `DEFAULT_MS_CLIENT_ID` en `src/shared/msClientId.ts` para una build de
release; la app de Azure debe permitir public client flows.

**El juego se cierra nada más abrir.** Abre la instancia → Logs y ejecuta **Repair files**. El aviso de crash y el
archivo más reciente de `crash-reports` suelen señalar el mod o loader responsable.

**Se usa la versión equivocada de Java.** Ajustes → Java y memoria → *Detect Java*, o deja que el launcher
descargue un runtime Temurin. La ruta por instancia tiene prioridad sobre la global.

**Falla la búsqueda en CurseForge.** El proxy comunitario puede estar dormido o limitado. Reintenta en un
momento; Modrinth sigue funcionando y **Both** cae a él automáticamente.

**Los mods no cargan.** Comprueba que el archivo coincida con el loader y la versión de Minecraft de la instancia,
y que esté activado en la pestaña Content.

**Quiero usar OptiFine.** OptiFine no es un loader compatible. En las versiones que lo permiten, añade el jar de
OptiFine a la carpeta `mods` de una instancia Forge; el launcher no ejecuta el instalador de OptiFine.

**¿El launcher gestiona keybinds o un nametag propio?** No. La edición de keybinds y la personalización del
nametag no forman parte del launcher; el único atajo de teclado es `Ctrl+K` para la paleta de comandos.

**Una actualización no se instaló.** Comprueba que `latest.yml` se publicó junto al instalador (el workflow lo
hace). Ejecutar el `Setup.exe` de la release aplica la actualización sin el actualizador interno, y ejecutarlo otra
vez repara una instalación cuyos archivos quedaron a medias.

**La ventana aparece en blanco tras actualizar.** Ajustes → Avanzado → *Reset and restart*, y si persiste
reinstala la última release.

**Al empaquetar falla `Cannot create symbolic link ... winCodeSign`.** Activa el Modo de desarrollador de Windows
o ejecuta la terminal como administrador para que electron-builder pueda extraer sus herramientas de firma.

Los logs están en `%APPDATA%\UnknowLauncher\logs\launcher.log` y en la carpeta `logs` de cada instancia.

## Contribuir

Los issues y pull requests son bienvenidos.

- Incluye la versión del launcher, la versión de Windows y la parte relevante de `launcher.log` en los informes
  de errores.
- Mantén los textos de la interfaz en inglés y sigue el estilo TypeScript/React existente; ejecuta
  `npm run typecheck` y `npm run lint` antes de abrir un pull request.
- No subas `.env`, claves de API ni datos personales. Las operaciones privilegiadas nuevas pasan por el puente
  IPC tipado en lugar de exponer Node al renderer.
- Escribe los mensajes de commit en inglés y mantén los cambios acotados.

## Licencia

MIT © 2026 Unknow Launcher. Ver [LICENSE](LICENSE).

Minecraft es una marca de Mojang Studios. Este proyecto no está afiliado a Mojang ni a Microsoft. El contenido
de CurseForge y Modrinth pertenece a sus respectivos autores.

## Créditos

- Mojang Studios y Microsoft por Minecraft y los servicios públicos de versiones y metadatos.
- Fabric, Quilt, Forge, NeoForge y Legacy Fabric por sus loaders y metadatos.
- CurseForge y Modrinth por sus API de contenido, y a los mantenedores del proxy comunitario de CurseForge.
- `skinview3d` y `three` por la vista previa 3D de skins.
- Electron, React, Vite, Tailwind CSS, Zustand y electron-builder por la base.
- A quienes reportan errores y prueban nuevas versiones de Minecraft.
