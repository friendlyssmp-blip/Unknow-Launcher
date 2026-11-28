Logos de marca y proveedores. Todos se usan desde codigo; no borres esta carpeta.

- app_logo.png            -> icono de la app. `npm run icons` genera build/icon.ico (16-256),
                             build/icon.icns, build/icon.png, build/icons/*.png, el icono del renderer
                             y docs/social-preview.png.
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

Las copias que consume el renderer estan en src/renderer/src/assets/logos y src/renderer/src/assets/brand.
Al reemplazar un logo, copia el archivo en ambas carpetas y ejecuta `npm run icons` / `npm run provider-icons`.
