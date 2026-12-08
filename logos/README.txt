Logos de marca y proveedores. Todos se usan desde codigo; no borres esta carpeta.

- logo_transparent.png   -> logo de la interfaz (fondo transparente). `npm run icons` genera
                             src/renderer/src/assets/brand/ui-{16..256}.png y ui.generated.ts.
- logo_midnight_backround.png -> icono de la app (fondo azul medianoche). `npm run icons` genera
                             build/icon.ico (16, 24, 32, 48, 64, 128 y 256), build/icon.icns,
                             build/icon.png (512), build/icons/*.png y docs/app-icon.png.
- unknow_launcher.png     -> wordmark de marca (cabecera, splash, Home, About).
- CurseForge_logo.svg     -> marca oficial de CurseForge (simple-icons), inlineada en ProviderIcon.tsx.
- Modrinth_logo.svg       -> marca oficial de Modrinth (simple-icons), inlineada en ProviderIcon.tsx.
- Fabric_logo.png         -> tambien se usa para Fabric Legacy (interno).
- Forge_logo.svg
- NeoForge_logo.png
- Quilt_logo.svg
- Vanilla_logo.png
- Discord_logo.svg
- GitHub_logo.png

Los logos de proveedores que consume el renderer estan en src/renderer/src/assets/logos.
Las dos versiones de la marca viven solo en esta carpeta y se procesan con `npm run icons`;
no copies derivados a mano. `npm run build` ejecuta el generador y falla si falta alguno de los dos archivos.
