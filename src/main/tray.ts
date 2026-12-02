import { app, Menu, Tray, nativeImage, type BrowserWindow } from 'electron'
import path from 'node:path'
import { listInstances } from './instances'
import { mainLog } from './logger'

let tray: Tray | null = null
let refreshTimer: NodeJS.Timeout | null = null

function iconPath(): string {
  if (app.isPackaged) return path.join(process.resourcesPath, 'icon.png')
  return path.join(app.getAppPath(), 'build', 'icon.png')
}

export function createTray(win: BrowserWindow, onQuit: () => void): void {
  if (tray) return
  let image = nativeImage.createFromPath(iconPath())
  if (image.isEmpty()) image = nativeImage.createEmpty()
  tray = new Tray(image.resize({ width: 16, height: 16 }))
  tray.setToolTip('Unknow Launcher')

  let shown = ''
  const rebuild = (): void => {
    const recent = [...listInstances()]
      .sort((a, b) => (b.lastPlayed ?? b.created) - (a.lastPlayed ?? a.created))
      .slice(0, 5)
    // The tray only needs a new menu when the list it shows changed: rebuilding
    // it every half minute was work nobody could see.
    const signature = recent.map((instance) => `${instance.id}:${instance.name}:${instance.lastPlayed ?? instance.created}`).join('|')
    if (signature === shown) return
    shown = signature
    const menu = Menu.buildFromTemplate([
      {
        label: 'Show Unknow Launcher',
        click: () => {
          if (win.isDestroyed()) return
          win.show()
          win.focus()
        }
      },
      { type: 'separator' },
      ...recent.map((instance) => ({
        label: instance.name,
        click: () => {
          if (win.isDestroyed()) return
          win.show()
          win.webContents.send('tray:play', instance.id)
        }
      })),
      ...(recent.length ? [{ type: 'separator' as const }] : []),
      {
        label: 'Open data folder',
        click: () => {
          void import('electron').then(({ shell }) => shell.openPath(app.getPath('userData')))
        }
      },
      { type: 'separator' },
      {
        label: 'Quit',
        click: onQuit
      }
    ])
    tray?.setContextMenu(menu)
  }

  rebuild()
  tray.on('double-click', () => {
    if (win.isDestroyed()) return
    win.show()
    win.focus()
  })
  refreshTimer = setInterval(rebuild, 30000)
  refreshTimer.unref?.()
  mainLog.info('Tray icon created')
}

export function destroyTray(): void {
  // The timer used to keep rebuilding a tray that no longer exists.
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
  tray?.destroy()
  tray = null
}
