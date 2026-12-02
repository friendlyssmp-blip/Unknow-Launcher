/**
 * Central index of every Settings option. The search bar, its synonyms and the
 * jump-to-setting behaviour all read from here, so a new option only has to be
 * added in one place (plus data-setting-id on the row it points at).
 *
 * Keywords carry both English and Spanish words on purpose: the UI is English,
 * but people search in their own language.
 */

export type SettingsSectionId =
  | 'general'
  | 'appearance'
  | 'java'
  | 'game'
  | 'content'
  | 'storage'
  | 'accounts'
  | 'network'
  | 'privacy'
  | 'advanced'
  | 'updates'
  | 'about'
  // Legacy ids kept for old routes and palette entries.
  | 'downloads'
  | 'instances'
  | 'modtools'

export interface SettingsSection {
  id: SettingsSectionId
  label: string
  /** Extra words that should find the whole category. */
  keywords: string[]
}

export interface SettingsOption {
  id: string
  section: SettingsSectionId
  title: string
  description?: string
  keywords: string[]
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: 'general', label: 'General', keywords: ['general', 'launcher', 'startup', 'inicio', 'arranque', 'bandeja', 'tray'] },
  {
    id: 'appearance',
    label: 'Appearance',
    keywords: ['appearance', 'look', 'theme', 'color', 'colour', 'apariencia', 'tema', 'colores', 'aspecto', 'estilo']
  },
  {
    id: 'java',
    label: 'Java & memory',
    keywords: ['java', 'memory', 'ram', 'heap', 'runtime', 'memoria', 'jvm', 'rendimiento']
  },
  { id: 'game', label: 'Game', keywords: ['game', 'window', 'resolution', 'juego', 'ventana', 'resolucion', 'pantalla'] },
  {
    id: 'content',
    label: 'Content & downloads',
    keywords: ['content', 'downloads', 'mods', 'cache', 'clean', 'modpack', 'descargas', 'contenido', 'duplicados']
  },
  {
    id: 'storage',
    label: 'Storage',
    keywords: ['storage', 'disk', 'space', 'size', 'cleanup', 'almacenamiento', 'disco', 'espacio', 'limpiar', 'tamano']
  },
  {
    id: 'accounts',
    label: 'Accounts',
    keywords: ['accounts', 'login', 'microsoft', 'offline', 'cuenta', 'cuentas', 'sesion', 'iniciar']
  },
  {
    id: 'network',
    label: 'Network',
    keywords: ['network', 'proxy', 'red', 'conexion', 'servidor']
  },
  {
    id: 'advanced',
    label: 'Advanced',
    keywords: ['advanced', 'debug', 'logs', 'reset', 'performance', 'avanzado', 'registro', 'reiniciar']
  },
  { id: 'updates', label: 'Updates', keywords: ['updates', 'version', 'actualizaciones', 'actualizar', 'novedades'] },
  { id: 'about', label: 'About', keywords: ['about', 'credits', 'acerca', 'creditos', 'version'] }
]

// Legacy category ids fold into the merged categories, so search can never land
// on a category that no longer exists. `privacy` lives inside Network.
const SECTION_ALIAS: Partial<Record<SettingsSectionId, SettingsSectionId>> = {
  downloads: 'content',
  instances: 'content',
  modtools: 'content',
  privacy: 'network'
}

const RAW_OPTIONS: SettingsOption[] = [
  // General
  {
    id: 'general-after-launch',
    section: 'general',
    title: 'After launching the game',
    description: 'What should the launcher do once Minecraft starts?',
    keywords: ['after launch', 'minimize', 'close', 'tray', 'despues de jugar', 'minimizar', 'cerrar']
  },
  {
    id: 'general-start-with-windows',
    section: 'general',
    title: 'Start with Windows',
    description: 'Open the launcher when you sign in.',
    keywords: ['startup', 'windows', 'autostart', 'inicio', 'arranque', 'automatico']
  },
  {
    id: 'general-close-to-tray',
    section: 'general',
    title: 'When the launcher closes',
    description: 'Stay in the background to finish downloads, or exit completely.',
    keywords: ['tray', 'close', 'exit', 'quit', 'background', 'bandeja', 'segundo plano', 'cerrar', 'salir']
  },
  {
    id: 'general-discord-rpc',
    section: 'general',
    title: 'Discord Rich Presence',
    description: 'Show the launcher and the running game in your Discord status.',
    keywords: ['discord', 'rich presence', 'rpc', 'estado', 'presencia']
  },
  {
    id: 'general-discord-instance',
    section: 'general',
    title: 'Show instance name on Discord',
    description: 'Off reads "Playing Minecraft" instead of the instance name.',
    keywords: ['discord', 'instance', 'name', 'privacy', 'privacidad', 'nombre', 'instancia']
  },
  {
    id: 'general-discord-time',
    section: 'general',
    title: 'Show time played on Discord',
    description: 'A play timer that starts when Minecraft opens.',
    keywords: ['discord', 'time', 'timer', 'played', 'tiempo', 'contador', 'cronometro']
  },
  {
    id: 'general-discord-activity',
    section: 'general',
    title: 'Show launcher activity on Discord',
    description: 'Sections, installs and launches; off keeps the presence while playing only.',
    keywords: ['discord', 'activity', 'browsing', 'sections', 'actividad', 'navegando', 'privacidad']
  },
  {
    id: 'general-discord-test',
    section: 'general',
    title: 'Test Discord presence',
    description: 'Publishes the current state and says whether Discord is connected.',
    keywords: ['discord', 'test', 'connected', 'probar', 'conectado', 'estado']
  },
  {
    id: 'general-export',
    section: 'general',
    title: 'Export settings',
    description: 'Save every option to a JSON backup.',
    keywords: ['export', 'backup', 'save', 'exportar', 'copia', 'guardar']
  },
  {
    id: 'general-import',
    section: 'general',
    title: 'Import settings',
    description: 'Restore options from a backup file.',
    keywords: ['import', 'restore', 'load', 'importar', 'restaurar', 'cargar']
  },

  // Appearance
  {
    id: 'appearance-theme',
    section: 'appearance',
    title: 'Theme presets',
    description: 'Midnight, Deep Ocean, Obsidian or Custom.',
    keywords: ['theme', 'preset', 'midnight', 'ocean', 'obsidian', 'custom', 'tema', 'paleta', 'medianoche', 'personalizado']
  },
  {
    id: 'appearance-accent',
    section: 'appearance',
    title: 'Custom accent',
    description: 'Used by the Custom theme; every other shade is derived.',
    keywords: ['accent', 'color', 'colour', 'custom', 'color de acento', 'personalizado', 'paleta', 'azul']
  },
  {
    id: 'appearance-compact',
    section: 'appearance',
    title: 'Compact mode',
    description: 'Use smaller cards and denser tables.',
    keywords: ['compact', 'density', 'size', 'compacto', 'densidad', 'tamano']
  },
  {
    id: 'appearance-sidebar-pinned',
    section: 'appearance',
    title: 'Keep the sidebar pinned',
    description: 'Show labels at all times instead of the collapsed rail.',
    keywords: ['sidebar', 'rail', 'pinned', 'barra lateral', 'fijar', 'menu']
  },
  {
    id: 'appearance-bg-saver',
    section: 'appearance',
    title: 'Reduce the background automatically',
    description: 'Freeze the stars and auroras while the frame rate is low.',
    keywords: ['background', 'fps', 'performance', 'saver', 'rendimiento', 'fondo', 'fluidez']
  },
  {
    id: 'appearance-background',
    section: 'appearance',
    title: 'Background intensity',
    description: 'Opacity of the stars, moon and auroras.',
    keywords: ['background', 'stars', 'aurora', 'intensity', 'fondo', 'estrellas', 'intensidad']
  },
  {
    id: 'appearance-moon',
    section: 'appearance',
    title: 'Moon',
    description: 'Draw the moon in the top-right corner.',
    keywords: ['moon', 'luna', 'fondo', 'background', 'noche']
  },
  {
    id: 'appearance-star-density',
    section: 'appearance',
    title: 'Star density',
    description: 'How many stars fill the sky.',
    keywords: ['stars', 'density', 'estrellas', 'densidad', 'cantidad']
  },
  {
    id: 'appearance-star-brightness',
    section: 'appearance',
    title: 'Star brightness',
    description: 'Glow of each star and its cross.',
    keywords: ['stars', 'brightness', 'brillo', 'estrellas', 'luminosidad']
  },
  {
    id: 'appearance-glow',
    section: 'appearance',
    title: 'Glow intensity',
    description: 'Accent halo on primary buttons and active rows.',
    keywords: ['glow', 'halo', 'brightness', 'brillo', 'resplandor']
  },
  {
    id: 'appearance-static-background',
    section: 'appearance',
    title: 'Static background',
    description: 'Keeps the stars, moon and auroras still.',
    keywords: ['static', 'background', 'freeze', 'estatico', 'fondo', 'quieto']
  },
  {
    id: 'appearance-pause-background',
    section: 'appearance',
    title: 'Pause background while playing',
    description: 'No animation while Minecraft runs.',
    keywords: ['pause', 'game', 'background', 'cpu', 'pausar', 'juego', 'fondo', 'rendimiento']
  },
  {
    id: 'appearance-background-image',
    section: 'appearance',
    title: 'Custom background image',
    description: 'Image, GIF or WebP behind the stars, blurred and dimmed.',
    keywords: ['background', 'image', 'gif', 'webp', 'wallpaper', 'fondo', 'imagen', 'personalizado']
  },
  {
    id: 'appearance-animations',
    section: 'appearance',
    title: 'Reduce animations',
    description: 'Turns off the intro motion, card tilt and background movement.',
    keywords: ['animations', 'motion', 'reduce', 'animaciones', 'movimiento', 'transiciones', 'reducir']
  },
  {
    id: 'appearance-intro',
    section: 'appearance',
    title: 'Show intro',
    description: 'The wordmark builds letter by letter on start.',
    keywords: ['intro', 'splash', 'startup', 'logo', 'animacion', 'inicio']
  },
  {
    id: 'appearance-intro-short',
    section: 'appearance',
    title: 'Short intro',
    description: 'Skips most of the animation and opens the launcher right away.',
    keywords: ['intro', 'short', 'skip', 'corta', 'saltar', 'rapido']
  },
  {
    id: 'appearance-animation-mode',
    section: 'appearance',
    title: 'GIF and WebP banners',
    description: 'Play, animate on hover, or pause animated banners.',
    keywords: ['gif', 'webp', 'banner', 'animated', 'banners', 'animados', 'pausar']
  },

  // Java & memory
  {
    id: 'java-recommended-ram',
    section: 'java',
    title: 'Use RAM recommended by the launcher',
    description: 'Picks a safe heap from your system memory and mod count.',
    keywords: ['ram', 'recommended', 'automatic', 'memory', 'memoria', 'recomendada', 'automatica']
  },
  {
    id: 'java-min-ram',
    section: 'java',
    title: 'Minimum RAM',
    description: 'Lower bound of the Java heap.',
    keywords: ['ram', 'min', 'minimum', 'memory', 'memoria', 'minima']
  },
  {
    id: 'java-max-ram',
    section: 'java',
    title: 'Maximum RAM',
    description: 'Upper bound of the Java heap.',
    keywords: ['ram', 'max', 'maximum', 'memory', 'memoria', 'maxima', 'asignar']
  },
  {
    id: 'java-detect',
    section: 'java',
    title: 'Detect Java',
    description: 'Scan this PC for installed Java runtimes.',
    keywords: ['java', 'detect', 'scan', 'detectar', 'buscar', 'runtime']
  },
  {
    id: 'java-download',
    section: 'java',
    title: 'Download Java 8, 17 or 21',
    description: 'Install a Temurin runtime the launcher manages.',
    keywords: ['java', 'download', 'temurin', 'install', 'descargar', 'instalar']
  },
  {
    id: 'java-custom-path',
    section: 'java',
    title: 'Custom Java path',
    description: 'Overrides detection for every instance without its own path.',
    keywords: ['java', 'path', 'custom', 'ruta', 'personalizada', 'ejecutable']
  },
  {
    id: 'java-jvm-args',
    section: 'java',
    title: 'Default JVM arguments',
    description: 'Applied to instances that use the default arguments.',
    keywords: ['jvm', 'args', 'arguments', 'flags', 'argumentos', 'parametros']
  },

  // Game
  {
    id: 'game-resolution',
    section: 'game',
    title: 'Window size',
    description: 'Default width and height for new instances.',
    keywords: ['window', 'resolution', 'width', 'height', 'ventana', 'resolucion', 'ancho', 'alto']
  },
  {
    id: 'game-fullscreen',
    section: 'game',
    title: 'Fullscreen by default',
    description: 'Launch new instances in fullscreen.',
    keywords: ['fullscreen', 'pantalla completa', 'ventana']
  },

  // Content & downloads
  {
    id: 'downloads-parallel',
    section: 'content',
    title: 'Parallel downloads',
    description: 'How many files can download at once.',
    keywords: ['parallel', 'downloads', 'concurrency', 'speed', 'descargas', 'simultaneas', 'velocidad']
  },
  {
    id: 'downloads-cache',
    section: 'content',
    title: 'Cache location',
    description: 'Where manifests and temporary files are stored.',
    keywords: ['cache', 'folder', 'temp', 'carpeta', 'temporal']
  },
  {
    id: 'downloads-clear',
    section: 'content',
    title: 'Clear cache',
    description: 'Remove cached manifests, news and temporary downloads.',
    keywords: ['cache', 'clear', 'delete', 'limpiar', 'borrar', 'vaciado']
  },
  {
    id: 'instances-folder',
    section: 'content',
    title: 'Instances folder',
    description: 'Where new instances are created.',
    keywords: ['instances', 'folder', 'path', 'instancias', 'carpeta', 'ruta', 'ubicacion']
  },
  {
    id: 'instances-watch-content',
    section: 'content',
    title: 'Detect file changes automatically',
    description: 'Updates the content list when files change on disk, without pressing Refresh.',
    keywords: ['watch', 'watcher', 'auto refresh', 'file changes', 'detect', 'detectar', 'cambios', 'archivos', 'refrescar']
  },
  {
    id: 'instances-watch-backup',
    section: 'content',
    title: 'Backup scan every N seconds',
    description: 'Extra folder scan while an instance is open, for OneDrive or network folders.',
    keywords: ['backup scan', 'rescan', 'interval', 'onedrive', 'network', 'respaldo', 'escaneo', 'intervalo']
  },
  {
    id: 'modtools-channel',
    section: 'content',
    title: 'Release channel for mod updates',
    description: 'Release, Beta or Alpha builds are offered when checking for updates.',
    keywords: ['channel', 'release', 'beta', 'alpha', 'canal', 'estable', 'actualizaciones']
  },
  {
    id: 'modtools-check-updates',
    section: 'content',
    title: 'Check for mod updates while cleaning',
    description: 'Marks mods with a newer build for this Minecraft version.',
    keywords: ['update', 'outdated', 'check', 'actualizar', 'desactualizados', 'comprobar']
  },
  {
    id: 'modtools-snapshots',
    section: 'content',
    title: 'Snapshot the mods folder before changes',
    description: 'Keeps a zip of the mod set so a cleaning can always be undone.',
    keywords: ['snapshot', 'backup', 'safety', 'copia', 'seguridad', 'respaldo']
  },
  {
    id: 'modtools-snapshot-count',
    section: 'content',
    title: 'Snapshots to keep',
    description: 'Older mod snapshots are removed once this limit is reached.',
    keywords: ['snapshots', 'keep', 'limit', 'copias', 'conservar', 'limite']
  },
  {
    id: 'modtools-auto-resolve',
    section: 'content',
    title: 'Resolve dependencies and conflicts automatically',
    description: 'Installs missing required mods and swaps conflicting builds.',
    keywords: ['dependencies', 'conflicts', 'resolve', 'dependencias', 'conflictos', 'resolver']
  },
  {
    id: 'modtools-preview',
    section: 'content',
    title: 'Show the review before applying',
    description: 'Every change is listed with checkboxes before anything moves.',
    keywords: ['preview', 'review', 'dry run', 'vista previa', 'revisar', 'confirmar']
  },
  {
    id: 'modtools-clear-cache',
    section: 'content',
    title: 'Clear mod caches',
    description: 'Forgets hashes and provider answers so the next scan is fresh.',
    keywords: ['cache', 'clear', 'hashes', 'limpiar', 'hashes', 'firmas']
  },

  // Storage
  {
    id: 'storage-summary',
    section: 'storage',
    title: 'Disk usage',
    description: 'How much space every launcher folder takes.',
    keywords: ['disk', 'usage', 'space', 'size', 'uso', 'disco', 'espacio', 'tamano', 'total']
  },
  {
    id: 'storage-scan',
    section: 'storage',
    title: 'Scan again',
    description: 'Measure every folder again in the background.',
    keywords: ['scan', 'refresh', 'measure', 'escanear', 'actualizar', 'medir']
  },
  {
    id: 'storage-instances',
    section: 'storage',
    title: 'Instances by size',
    description: 'Sort and expand each instance to see what takes the space.',
    keywords: ['instances', 'size', 'per instance', 'instancias', 'tamano', 'carpeta']
  },
  {
    id: 'storage-clean',
    section: 'storage',
    title: 'Clean up',
    description: 'Preview the caches, logs and trash that can be removed.',
    keywords: ['clean', 'cleanup', 'free', 'delete', 'limpiar', 'liberar', 'borrar', 'basura']
  },
  {
    id: 'storage-backups-keep',
    section: 'storage',
    title: 'Backups to keep',
    description: 'Older world backups are removed automatically.',
    keywords: ['backups', 'keep', 'limit', 'respaldos', 'conservar', 'limite']
  },
  {
    id: 'storage-locations',
    section: 'storage',
    title: 'Locations',
    description: 'Where data, instances, cache, logs and runtimes live.',
    keywords: ['locations', 'paths', 'folder', 'ubicaciones', 'rutas', 'carpeta', 'onedrive']
  },

  // Accounts
  {
    id: 'accounts-add-microsoft',
    section: 'accounts',
    title: 'Add Microsoft account',
    description: 'Sign in to play online and use skins.',
    keywords: ['microsoft', 'account', 'login', 'sign in', 'cuenta', 'iniciar sesion', 'entrar', 'online']
  },
  {
    id: 'accounts-add-offline',
    section: 'accounts',
    title: 'Add offline account',
    description: 'Play without a Microsoft account (online-mode=false).',
    keywords: ['offline', 'account', 'local', 'cuenta', 'sin conexion', 'local']
  },
  {
    id: 'accounts-list',
    section: 'accounts',
    title: 'Signed in accounts',
    description: 'Switch or remove accounts.',
    keywords: ['accounts', 'switch', 'remove', 'cuentas', 'cambiar', 'eliminar']
  },

  // Network & privacy
  {
    id: 'network-proxy',
    section: 'network',
    title: 'HTTP proxy',
    description: 'Route launcher traffic through a proxy. Applied immediately.',
    keywords: ['proxy', 'network', 'http', 'red', 'conexion', 'servidor']
  },
  {
    id: 'privacy-data',
    section: 'network',
    title: 'Stored data',
    description: 'Accounts, instances and logs stay on this PC.',
    keywords: ['data', 'stored', 'local', 'telemetry', 'datos', 'almacenados', 'privado', 'privacidad']
  },

  // Advanced
  {
    id: 'advanced-debug',
    section: 'advanced',
    title: 'Debug logging',
    description: 'Writes verbose logs to launcher.log.',
    keywords: ['debug', 'logging', 'verbose', 'logs', 'depurar', 'registro', 'detallado']
  },
  {
    id: 'advanced-logs',
    section: 'advanced',
    title: 'Open logs',
    description: 'Main process log file.',
    keywords: ['logs', 'open', 'log', 'registros', 'abrir', 'errores']
  },
  {
    id: 'advanced-perf',
    section: 'advanced',
    title: 'Performance overlay',
    description: 'Shows FPS, CPU, memory and event-loop lag in the corner.',
    keywords: ['performance', 'fps', 'cpu', 'ram', 'overlay', 'diagnostico', 'rendimiento', 'lag']
  },
  // Updates
  {
    id: 'updates-check',
    section: 'updates',
    title: 'Launcher update',
    description: 'Check now, download and install the newest version.',
    keywords: ['update', 'version', 'upgrade', 'actualizacion', 'actualizar', 'novedades']
  },
  {
    id: 'updates-interval',
    section: 'updates',
    title: 'Check for updates every',
    description: 'How often background update checks run.',
    keywords: ['interval', 'check', 'automatic', 'intervalo', 'comprobar', 'automatico']
  },
  {
    id: 'updates-auto-install',
    section: 'updates',
    title: 'Automatically download and install updates',
    description: 'Restarts the launcher as soon as an update is ready.',
    keywords: ['auto', 'install', 'silent', 'automatico', 'instalar', 'reiniciar']
  },

  // About
  {
    id: 'about-version',
    section: 'about',
    title: 'Version and system information',
    description: 'Installed build, CPU and memory.',
    keywords: ['version', 'about', 'system', 'acerca', 'sistema', 'informacion']
  },
  {
    id: 'about-credits',
    section: 'about',
    title: 'Credits',
    description: 'Who builds the launcher.',
    keywords: ['credits', 'author', 'creditos', 'autor', 'creador']
  }
]

export const SETTINGS_OPTIONS: SettingsOption[] = RAW_OPTIONS.map((option) => ({
  ...option,
  section: SECTION_ALIAS[option.section] ?? option.section
}))

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
}

/** Capped Levenshtein distance, enough for one or two typos on short words. */
function distance(a: string, b: string): number {
  if (a === b) return 0
  if (Math.abs(a.length - b.length) > 2) return 3
  const rows = a.length + 1
  const cols = b.length + 1
  let previous = Array.from({ length: cols }, (_, index) => index)
  for (let row = 1; row < rows; row++) {
    const current = [row]
    for (let col = 1; col < cols; col++) {
      const cost = a[row - 1] === b[col - 1] ? 0 : 1
      current[col] = Math.min(previous[col] + 1, current[col - 1] + 1, previous[col - 1] + cost)
    }
    previous = current
  }
  return previous[cols - 1]
}

function isSubsequence(text: string, term: string): boolean {
  let index = 0
  for (const char of text) {
    if (char === term[index]) index++
    if (index === term.length) return true
  }
  return false
}

/** Higher is better; 0 means the term is not in this text at all. */
function scoreText(text: string, term: string): number {
  const value = normalize(text)
  if (!value || !term) return 0
  if (value === term) return 130
  if (value.startsWith(term)) return 110
  const index = value.indexOf(term)
  if (index >= 0) {
    const boundary = index === 0 || /[\s&·/(),-]/.test(value[index - 1])
    return boundary ? 95 : 70
  }
  let best = 0
  for (const word of value.split(/[^\p{L}\p{N}+]+/u)) {
    if (!word) continue
    if (term.length >= 3 && word.startsWith(term)) best = Math.max(best, 70)
    if (term.length >= 3 && Math.abs(word.length - term.length) <= 2) {
      const delta = distance(word, term)
      if (delta <= (term.length <= 4 ? 1 : 2)) best = Math.max(best, 60 - delta * 10)
    }
  }
  if (term.length >= 3 && isSubsequence(value, term)) best = Math.max(best, 35)
  return best
}

export interface SettingsMatch {
  option: SettingsOption
  score: number
  section: SettingsSection
}

/**
 * Scored search across titles, descriptions, category labels and keywords.
 * A match in the title always outranks a match in a synonym.
 */
export function searchSettings(query: string): SettingsMatch[] {
  const raw = query.trim()
  if (!raw) return []
  const term = normalize(raw)
  const words = term.split(/\s+/).filter(Boolean)
  const sectionById = new Map(SETTINGS_SECTIONS.map((section) => [section.id, section]))
  const matches: SettingsMatch[] = []

  for (const option of SETTINGS_OPTIONS) {
    const section = sectionById.get(option.section)
    if (!section) continue
    const title = scoreText(option.title, term)
    const description = scoreText(option.description ?? '', term) * 0.6
    const keywords = Math.max(0, ...option.keywords.map((keyword) => scoreText(keyword, term))) * 0.75
    const sectionScore =
      Math.max(scoreText(section.label, term), Math.max(0, ...section.keywords.map((k) => scoreText(k, term)))) * 0.5
    let score = Math.max(title, description, keywords, sectionScore)
    // Multi-word queries ("ram maxima") should still find one option.
    if (score > 0 && words.length > 1) {
      const haystack = normalize(
        [option.title, option.description ?? '', ...option.keywords, section.label, ...section.keywords].join(' ')
      )
      const allPresent = words.every((word) => haystack.includes(word) || scoreText(haystack, word) > 40)
      if (!allPresent) score *= 0.5
      else score += 15
    }
    if (score <= 0) continue
    matches.push({ option, score, section })
  }

  return matches.sort((a, b) => b.score - a.score || a.option.title.localeCompare(b.option.title)).slice(0, 24)
}

/** Results grouped by category, keeping the category order of the sidebar. */
export function groupSettingsMatches(matches: SettingsMatch[]): { section: SettingsSection; matches: SettingsMatch[] }[] {
  const bySection = new Map<SettingsSectionId, SettingsMatch[]>()
  for (const match of matches) {
    const list = bySection.get(match.option.section) ?? []
    list.push(match)
    bySection.set(match.option.section, list)
  }
  return SETTINGS_SECTIONS.filter((section) => bySection.has(section.id)).map((section) => ({
    section,
    matches: bySection.get(section.id) ?? []
  }))
}
