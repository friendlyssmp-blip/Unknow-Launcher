# Unknow Capes

Mod de **cliente** para Fabric (funciona en Quilt) que hace que los jugadores vean
las capas personalizadas de otros jugadores a partir de una lista JSON compartida.
Nada más: sin skins, sin nametags, sin menús, sin extras.

- Solo cliente: en un servidor no se ejecuta nada del lado del servidor ni se envía nada.
- Un solo hook, sin Fabric API (solo Fabric Loader).
- Si algo falla, se ve la capa vanilla.

## Versiones

| Minecraft | Loader | JDK |
|---|---|---|
| 26.3 | Fabric Loader ≥ 0.16 (Quilt compatible) | 25 para ejecutar; el jar se compila con `--release 21` |

Minecraft 26.3 se publica **sin ofuscar**, así que no hay mappings ni refmap: los
nombres del código son los del runtime.

## Build

```bash
./gradlew build        # compila + tests
./gradlew jar          # jar en build/libs (C:/unknowcapes-build/libs)
```

El directorio de build está fuera de OneDrive a propósito (`C:/unknowcapes-build`),
porque los placeholders de Files-On-Demand corrompen las cachés de Loom.

## Punto exacto del hook (verificado en el jar de 26.3)

| Pieza | Nombre real |
|---|---|
| Dato de piel | `net.minecraft.world.entity.player.PlayerSkin` (record: `body`, `cape`, `elytra`, `model`, `secure`) |
| Textura | `net.minecraft.core.ClientAsset$ResourceTexture(Identifier)` |
| Fuente | `net.minecraft.client.entity.ClientAvatarEntity#getSkin()` |
| Hook | `net.minecraft.client.renderer.entity.player.AvatarRenderer#extractRenderState(Avatar, AvatarRenderState, float)` → `state.skin` |
| Capa | `CapeLayer#submit` → `skin.cape().texturePath()` |
| Élitro | `WingsLayer#getPlayerElytraTexture(state)` → `skin.elytra()`, si no hay, `skin.cape()` |

El mixin reemplaza `state.skin` al final de `extractRenderState`. Como `CapeLayer`
y `WingsLayer` leen ese mismo campo, **un solo mixin cubre capa y élitro**.

## Config (`config/unknow-capes.json`)

Se crea sola en el primer arranque.

```json
{
  "enabled": true,
  "url": "https://raw.githubusercontent.com/friendlyssmp-blip/Unknow-Launcher-cosmetics/main/mod/capes.json",
  "refreshMinutes": 10,
  "allowedHosts": ["raw.githubusercontent.com", "cdn.jsdelivr.net"],
  "overrideOfficialCape": true,
  "connectTimeoutSeconds": 5,
  "readTimeoutSeconds": 10,
  "maxManifestBytes": 262144,
  "maxCapeBytes": 2097152,
  "maxCapeWidth": 4096,
  "maxCapeHeight": 2048
}
```

`-Dunknow.capes.url=https://...` sobrescribe `url` sin tocar el archivo. La URL
por defecto apunta a `friendlyssmp-blip/Unknow-Launcher-cosmetics`, en `mod/capes.json`.

## Formato del JSON

```json
{
  "version": 1,
  "capes": {
    "unknow": "https://raw.githubusercontent.com/user/repo/main/unknow.png"
  },
  "players": {
    "5f1c3e0f0d8e4b8f9c1e2d3a4b5c6d7e": "unknow",
    "nombreenminusculas": "unknow"
  }
}
```

- Claves de `players`: UUID **sin guiones** o nombre **en minúsculas**. Se admiten
  ambos porque una cuenta offline tiene un UUID distinto del real.
- Si una clave no existe en `capes`, se descarta.
- PNG de capa: 64x32 o múltiplos (128x64, 256x128…), proporción 2:1.

## Comportamiento de red

- Una descarga del JSON al iniciar y refresco cada `refreshMinutes` en un hilo
  daemon de prioridad mínima, con `ETag`/`If-None-Match` (304 no descarga nada).
- Caché en `config/unknow-capes-cache/` (JSON + ETag + PNGs): funciona sin internet.
- Sin peticiones por jugador: la lista se baja una vez.
- Solo HTTPS, solo hosts de `allowedHosts` (y sus subdominios), puerto 443,
  sin `userinfo`, redirecciones revalidadas salto a salto (máx. 3), cuerpo cortado
  en `maxManifestBytes`/`maxCapeBytes`.
- Reintentos con espera creciente (30 s, 60 s, 120 s… hasta el intervalo) y **un
  solo aviso de log** por tipo de fallo.

## Camino caliente

`extractRenderState` → dos consultas O(1) (`UUID` → cape id → textura registrada),
sin asignaciones en el caso normal, sin disco, sin red, sin decodificar. Si el
jugador no está en la lista, no se toca `state.skin`.

Las texturas se decodifican en el hilo de descarga (`NativeImage.read(byte[])`) y
se registran en el hilo del juego (`Minecraft#execute`), una vez por capa.

## Prueba manual rápida

1. Publica un JSON como `example/capes.json` en un host de `allowedHosts` (por defecto, `mod/capes.json` del repo de cosméticos) y pon su URL en `config/unknow-capes.json`.
2. `./gradlew runClient`.
3. Entra a un mundo: los jugadores de la lista llevan la capa; con élitros puestos, la misma imagen va en las alas.

## Tests

```bash
./gradlew test
```

Cubren el parser del JSON (versión, tamaño, URLs no-HTTPS, referencias huérfanas,
normalización de claves), el validador de PNG (firma, proporción, múltiplos,
límites) y la política HTTPS (esquema, allow-list, subdominios, puerto, userinfo).

## Licencia

MIT.
