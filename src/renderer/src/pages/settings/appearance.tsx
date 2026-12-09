import { useState } from 'react'
import { Download, Gauge, ImagePlus, Save, Upload, X } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Segmented, Toggle } from '../../components/ui'
import { ColorPicker } from '../../components/ColorPicker'
import { THEME_ORDER, THEME_PRESETS } from '../../lib/theme'
import { cn, mediaUrl } from '../../lib/utils'
import { Note, Panel, Row, SectionHeader, Slider, type SectionProps } from './parts'
import type { AppSettings } from '@shared/types'

const CUSTOM_SWATCH = 'conic-gradient(from 210deg, #3560E0, #4C7DFF, #7FA2FF, #6C7BFF, #3560E0)'

export function AppearanceSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const toast = useApp((state) => state.toast)
  const [naming, setNaming] = useState(false)
  const [themeName, setThemeName] = useState('')
  const [measuring, setMeasuring] = useState(false)
  const [meter, setMeter] = useState<{
    animatedFps: number
    animatedCpu: number
    stillFps: number
    stillCpu: number
    verdict: string
  } | null>(null)

  const saveTheme = (): void => {
    const name = themeName.trim() || `Theme ${settings.themes.length + 1}`
    patch({
      themes: [
        {
          id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`,
          name: name.slice(0, 48),
          accent: settings.accent,
          theme: settings.theme,
          backgroundImage: settings.backgroundImage,
          backgroundPaletteMode: settings.backgroundPaletteMode,
          createdAt: Date.now()
        },
        ...settings.themes
      ].slice(0, 24)
    })
    setNaming(false)
    setThemeName('')
  }

  /**
   * Real numbers, not an estimate: 2.2 s of frames and the main-process CPU
   * with the background animating, then the same with it frozen. The setting
   * is put back afterwards, even when the sample throws.
   */
  const measure = async (): Promise<void> => {
    if (!settings.backgroundImage) {
      toast('info', 'Pick a background image first.')
      return
    }
    setMeasuring(true)
    const sample = async (): Promise<{ fps: number; cpu: number }> => {
      const before = await window.api.app.perf()
      let frames = 0
      const start = performance.now()
      await new Promise<void>((resolve) => {
        const tick = (): void => {
          frames += 1
          if (performance.now() - start < 2200) requestAnimationFrame(tick)
          else resolve()
        }
        requestAnimationFrame(tick)
      })
      const after = await window.api.app.perf()
      const seconds = (performance.now() - start) / 1000
      return {
        fps: Math.round(frames / Math.max(0.5, seconds)),
        cpu: Math.round(Math.max(before.cpuPercent, after.cpuPercent))
      }
    }
    const original = settings.backgroundPerformanceMode
    try {
      const animated = await sample()
      await patch({ backgroundPerformanceMode: true })
      await new Promise((resolve) => setTimeout(resolve, 700))
      const still = await sample()
      setMeter({
        animatedFps: animated.fps,
        animatedCpu: animated.cpu,
        stillFps: still.fps,
        stillCpu: still.cpu,
        verdict:
          still.fps - animated.fps >= 4 || animated.cpu - still.cpu >= 8
            ? 'The performance mode is worth using on this machine.'
            : 'No measurable difference: the background is not your bottleneck.'
      })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The measurement failed')
    } finally {
      await patch({ backgroundPerformanceMode: original })
      setMeasuring(false)
    }
  }

  const exportThemes = async (): Promise<void> => {
    try {
      const file = await window.api.theme.exportThemes(settings.themes)
      if (file) toast('success', `Themes saved to ${file}`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not export the themes')
    }
  }

  const importThemes = async (): Promise<void> => {
    try {
      const themes = await window.api.theme.importThemes()
      if (!themes) return
      const merged = [...themes, ...settings.themes]
        .filter(
          (theme, index, all) => all.findIndex((entry) => entry.id === theme.id) === index
        )
        .slice(0, 24)
      patch({ themes: merged })
      toast('success', `${themes.length} theme(s) imported`)
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'Could not import the themes')
    }
  }

  const pickImage = async (): Promise<void> => {
    try {
      const file = await window.api.app.pickFile([
        { name: 'Image', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] }
      ])
      if (file) patch({ backgroundImage: file })
    } catch (error) {
      toast('error', error instanceof Error ? error.message : 'The image could not be opened.')
    }
  }

  return (
    <>
      <SectionHeader
        title="Appearance"
        subtitle="Midnight blue on near-black: a quiet sky behind every screen, never competing with the content."
      />

      <Panel title="Theme" id="appearance-theme" onReset={() => reset('theme')}>
        <div className="grid grid-cols-2 gap-2 py-3 sm:grid-cols-4">
          {THEME_ORDER.map((id) => {
            const preset = id === 'custom' ? null : THEME_PRESETS[id]
            const active = settings.theme === id
            return (
              <button
                key={id}
                onClick={() => patch({ theme: id, ...(preset ? { accent: preset.accent } : {}) })}
                className={cn(
                  'group relative flex items-center gap-2.5 rounded-xl border px-3 py-2.5 text-left transition-colors',
                  active ? 'border-accent/50 bg-accent/[0.08]' : 'border-white/[0.06] hover:border-white/15'
                )}
              >
                <span
                  className="h-7 w-7 shrink-0 rounded-full border border-white/10"
                  style={{
                    background: preset ? `linear-gradient(135deg, ${preset.accent}, ${preset.secondary})` : CUSTOM_SWATCH
                  }}
                />
                <span className="min-w-0">
                  <span className="block truncate text-[11.5px] font-medium text-neutral-200">
                    {preset?.label ?? 'Custom'}
                  </span>
                  <span className="block text-[9.5px] uppercase tracking-wide text-neutral-600">
                    {preset ? preset.accent : 'your color'}
                  </span>
                </span>
                {active && <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />}
              </button>
            )
          })}
        </div>
        {/* Both rows belong to Custom only: the presets own their own surface
            and accent, so showing them would promise a change that is not
            applied. `display: none` keeps the panel from reserving space. */}
        {settings.theme === 'custom' && (
          <Row
            id="appearance-accent"
            title="Custom accent"
            description="Hover, pressed and the lighter highlight are derived from it."
            onReset={() => reset('accent')}
          >
            <ColorPicker
              value={settings.accent}
              onChange={(hex) => patch({ theme: 'custom', accent: hex })}
            />
          </Row>
        )}
        {settings.theme === 'custom' && (
          <Row
            id="appearance-background-color"
            title="Background colour"
            description="The window and the panels take this tint, dark enough for the text to stay readable."
            onReset={() => reset('backgroundColor')}
          >
            <ColorPicker
              value={settings.backgroundColor ?? '#0A1020'}
              onChange={(hex) => patch({ backgroundColor: hex })}
            />
          </Row>
        )}
      </Panel>

      <Panel
        title="Layout"
        onReset={() => {
          reset('compact')
          reset('sidebarPinned')
        }}
      >
        <Row
          id="appearance-compact"
          title="Compact mode"
          description="Smaller type and denser tables, for small screens."
          onReset={() => reset('compact')}
        >
          <Toggle checked={settings.compact} onChange={(value) => patch({ compact: value })} />
        </Row>
        <Row
          id="appearance-sidebar-pinned"
          title="Keep the sidebar pinned"
          description="Show labels at all times instead of collapsing to icons."
          onReset={() => reset('sidebarPinned')}
        >
          <Toggle checked={settings.sidebarPinned} onChange={(value) => patch({ sidebarPinned: value })} />
        </Row>
        <Row
          id="appearance-glow"
          title="Glow intensity"
          description="Accent halo on primary buttons and active rows."
          onReset={() => reset('glowIntensity')}
        >
          <Slider
            value={settings.glowIntensity}
            min={0}
            max={1}
            step={0.05}
            onChange={(value) => patch({ glowIntensity: value })}
            label="Glow intensity"
          />
        </Row>
      </Panel>

      <Panel
        title="Background"
        description="A night sky or your own picture behind every screen. Every animated layer stops when the window is in the background."
        onReset={() => {
          reset('moonEnabled')
          reset('starDensity')
          reset('starBrightness')
          reset('backgroundIntensity')
          reset('backgroundImage')
        }}
      >
        <Row
          id="appearance-background-type"
          title="Background"
          description="Night sky is the animated starfield. Image / GIF draws a picture of yours behind it."
        >
          <Segmented
            size="sm"
            value={settings.backgroundImage ? 'image' : 'sky'}
            onChange={(value) => {
              // Picking the image opens the file dialog right away; going back
              // to the sky removes it, so the two modes never mix.
              if (value === 'sky') patch({ backgroundImage: null })
              else void pickImage()
            }}
            options={[
              { value: 'sky', label: 'Night sky' },
              { value: 'image', label: 'Image / GIF' }
            ]}
          />
        </Row>
        {!settings.backgroundImage ? (
          <>
        <Row
          id="appearance-background"
          title="Background intensity"
          description="Opacity of the stars, moon and auroras."
          onReset={() => reset('backgroundIntensity')}
        >
          <Slider
            value={settings.backgroundIntensity}
            min={0}
            max={1}
            step={0.05}
            onChange={(value) => patch({ backgroundIntensity: value })}
            label="Background intensity"
          />
        </Row>
        <Row
          id="appearance-moon"
          title="Moon"
          description="Top-right corner, partly out of frame, with a soft halo."
          onReset={() => reset('moonEnabled')}
        >
          <Toggle checked={settings.moonEnabled} onChange={(value) => patch({ moonEnabled: value })} />
        </Row>
        <Row
          id="appearance-star-density"
          title="Star density"
          description="How many stars fill the sky. Near stars get a four-point cross."
          onReset={() => reset('starDensity')}
        >
          <Slider
            value={settings.starDensity}
            min={0.2}
            max={1.6}
            step={0.1}
            onChange={(value) => patch({ starDensity: value })}
            label="Star density"
          />
        </Row>
        <Row
          id="appearance-static-background"
          title="Static"
          description="Keeps the stars and the moon still."
          onReset={() => reset('staticBackground')}
        >
          <Toggle checked={settings.staticBackground} onChange={(value) => patch({ staticBackground: value })} />
        </Row>
          </>
        ) : (
          <>
        <Row
          id="appearance-background-image"
          title="Image / GIF"
          description="PNG, JPG, WebP or GIF. Drawn behind the stars, blurred and dimmed."
          onReset={() => reset('backgroundImage')}
        >
          <div className="flex items-center gap-2">
            <div className="checker h-10 w-16 shrink-0 overflow-hidden rounded-md border border-white/10">
              <img
                src={mediaUrl(settings.backgroundImage ?? undefined)}
                alt=""
                className="h-full w-full object-cover"
              />
            </div>
            <Button variant="secondary" size="sm" onClick={() => void pickImage()}>
              <ImagePlus size={12} /> Change
            </Button>
            <Button variant="ghost" size="sm" onClick={() => patch({ backgroundImage: null })}>
              <X size={12} /> Remove
            </Button>
          </div>
        </Row>
        <Row
          id="appearance-background-blur"
          title="Blur"
          description="A downscale instead of a live CSS filter: same softness, far less GPU work."
          onReset={() => reset('backgroundBlur')}
        >
          <Slider
            value={Math.min(20, settings.backgroundBlur)}
            min={0}
            max={20}
            step={1}
            onChange={(value) => patch({ backgroundBlur: value })}
            label="Blur in pixels"
            format={(value) => `${Math.round(value)} px`}
          />
        </Row>
        <Row
          id="appearance-background-dim"
          title="Darken"
          description="Keeps the stars and the text readable over a bright picture."
          onReset={() => reset('backgroundDim')}
        >
          <Slider
            value={settings.backgroundDim}
            min={0}
            max={1}
            step={0.05}
            onChange={(value) => patch({ backgroundDim: value })}
            label="Darkening percentage"
            format={(value) => `${Math.round(value * 100)}%`}
          />
        </Row>
        <Row
          id="appearance-palette-mode"
          title="Colours from image"
          description="A 48x48 read of the picture in the main process picks the accent. Manual keeps the colour you chose."
          onReset={() => reset('backgroundPaletteMode')}
        >
          <Segmented
            size="sm"
            value={settings.backgroundPaletteMode}
            onChange={(value) => patch({ backgroundPaletteMode: value })}
            options={[
              { value: 'auto', label: 'Auto' },
              { value: 'manual', label: 'Manual' }
            ]}
          />
        </Row>
          </>
        )}

        <Row
          id="appearance-pause-background"
          title="Pause while playing"
          description="No animation while Minecraft runs, so the game keeps the whole GPU."
          onReset={() => reset('pauseBackgroundWhilePlaying')}
        >
          <Toggle
            checked={settings.pauseBackgroundWhilePlaying}
            onChange={(value) => patch({ pauseBackgroundWhilePlaying: value })}
          />
        </Row>
        <Row
          id="appearance-bg-saver"
          title="Reduce automatically if FPS drops"
          description="Under 40 fps for two seconds the background freezes until the frame rate recovers."
          onReset={() => reset('backgroundAutoSaver')}
        >
          <Toggle checked={settings.backgroundAutoSaver} onChange={(value) => patch({ backgroundAutoSaver: value })} />
        </Row>
        <Row
          id="appearance-background-performance"
          title="Performance mode"
          description="One still frame of the picture: a GIF stops decoding entirely."
          onReset={() => reset('backgroundPerformanceMode')}
        >
          <Toggle
            checked={settings.backgroundPerformanceMode}
            onChange={(value) => patch({ backgroundPerformanceMode: value })}
          />
        </Row>
        <Note>The star count follows the window area, so a large screen gets a wider sky instead of bigger dots.</Note>
      </Panel>

      <Panel
        title="Themes you keep"
        description="Save the current colours and background, then apply them in one click. Export them to move them to another computer."
        onReset={() => patch({ themes: [] })}
      >
        <div className="flex flex-wrap items-center gap-2 py-2">
          {naming ? (
            <div className="flex items-center gap-1">
              <input
                autoFocus
                value={themeName}
                onChange={(event) => setThemeName(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') saveTheme()
                  if (event.key === 'Escape') setNaming(false)
                }}
                placeholder="Theme name"
                maxLength={48}
                className="h-7 w-40 rounded-md border border-white/10 bg-ink-900 px-2 text-[11px] text-neutral-200 outline-none focus:border-accent/60"
              />
              <Button variant="primary" size="xs" onClick={saveTheme}>
                Save
              </Button>
              <Button variant="ghost" size="xs" onClick={() => setNaming(false)}>
                Cancel
              </Button>
            </div>
          ) : (
            <Button variant="secondary" size="sm" onClick={() => setNaming(true)}>
              <Save size={12} /> Save current theme
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => void exportThemes()}>
            <Download size={12} /> Export
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void importThemes()}>
            <Upload size={12} /> Import
          </Button>
          <Button variant="ghost" size="sm" disabled={measuring} onClick={() => void measure()}>
            <Gauge size={12} /> {measuring ? 'Measuring...' : 'Measure background'}
          </Button>
        </div>
        {meter && (
          <p className="pb-2 text-[10.5px] leading-relaxed text-neutral-500">
            Animated: <span className="text-neutral-300">{meter.animatedFps} FPS</span>, CPU{' '}
            <span className="text-neutral-300">{meter.animatedCpu}%</span> — frozen:{' '}
            <span className="text-neutral-300">{meter.stillFps} FPS</span>, CPU{' '}
            <span className="text-neutral-300">{meter.stillCpu}%</span>. {meter.verdict}
          </p>
        )}
        <div className="flex flex-wrap gap-2 pb-2">
          {settings.themes.length === 0 && (
            <span className="text-[10.5px] text-neutral-600">No saved themes yet.</span>
          )}
          {settings.themes.map((theme) => (
            <div
              key={theme.id}
              className="flex items-center gap-1.5 rounded-lg border border-white/[0.08] px-2 py-1.5"
            >
              <span
                className="h-4 w-4 rounded-full border border-white/15"
                style={{ background: theme.accent }}
              />
              <button
                onClick={() =>
                  patch({
                    accent: theme.accent,
                    theme: theme.theme,
                    backgroundImage: theme.backgroundImage,
                    backgroundPaletteMode: theme.backgroundPaletteMode
                  })
                }
                title={`Apply ${theme.name}`}
                className="max-w-[130px] truncate text-[10.5px] text-neutral-300 hover:text-accent"
              >
                {theme.name}
              </button>
              <button
                onClick={() => patch({ themes: settings.themes.filter((entry) => entry.id !== theme.id) })}
                title={`Delete ${theme.name}`}
                aria-label={`Delete ${theme.name}`}
                className="text-neutral-600 hover:text-red-400"
              >
                <X size={10} />
              </button>
            </div>
          ))}
        </div>
      </Panel>

      <Panel
        title="Motion"
        onReset={() => {
          reset('animations')
          reset('showIntro')
          reset('shortIntro')
          reset('animationMode')
        }}
      >
        <Row
          id="appearance-animations"
          title="Reduce animations"
          description="Turns off the intro motion, card tilt and background movement. Follows the system setting too."
          onReset={() => reset('animations')}
        >
          <Toggle checked={!settings.animations} onChange={(value) => patch({ animations: !value })} />
        </Row>
        <Row id="appearance-intro" title="Show intro" description="The wordmark builds letter by letter on start." onReset={() => reset('showIntro')}>
          <Toggle checked={settings.showIntro} onChange={(value) => patch({ showIntro: value })} />
        </Row>
        <Row
          id="appearance-intro-short"
          title="Short intro"
          description="Skips most of the animation and opens the launcher right away."
          onReset={() => reset('shortIntro')}
        >
          <Toggle
            checked={settings.shortIntro}
            disabled={!settings.showIntro}
            onChange={(value) => patch({ shortIntro: value })}
          />
        </Row>
        <Row
          id="appearance-animation-mode"
          title="GIF and WebP banners"
          description="Instance and group banners can animate. Paused shows the first frame and saves GPU time."
          onReset={() => reset('animationMode')}
        >
          <Segmented
            size="sm"
            value={settings.animationMode}
            onChange={(value) => patch({ animationMode: value })}
            options={[
              { value: 'full', label: 'Play' },
              { value: 'reduced', label: 'On hover' },
              { value: 'paused', label: 'Paused' }
            ]}
          />
        </Row>
      </Panel>

      <Panel
        title="Notifications"
        id="appearance-notifications"
        onReset={() => {
          reset('toastPosition')
          reset('toastOnlyErrors')
          reset('toastDoNotDisturb')
        }}
      >
        <Row
          id="appearance-toast-position"
          title="Position"
          description="Where notices appear. They stay small and never cover Play or Install."
          onReset={() => reset('toastPosition')}
        >
          <select
            value={settings.toastPosition}
            onChange={(event) =>
              patch({ toastPosition: event.target.value as AppSettings['toastPosition'] })
            }
            className="h-7 rounded-md border border-white/10 bg-ink-900 px-2 text-[11px] text-neutral-200 outline-none focus:border-accent/60"
          >
            <option value="bottom-right">Bottom right</option>
            <option value="bottom-left">Bottom left</option>
            <option value="top-right">Top right</option>
            <option value="top-left">Top left</option>
          </select>
        </Row>
        <Row
          id="appearance-toast-errors"
          title="Only errors"
          description="Hide info and success notices. Errors always show until you close them."
          onReset={() => reset('toastOnlyErrors')}
        >
          <Toggle checked={settings.toastOnlyErrors} onChange={(value) => patch({ toastOnlyErrors: value })} />
        </Row>
        <Row
          id="appearance-toast-dnd"
          title="Do not disturb while playing"
          description="Quiet notices wait until the game closes. Errors still appear."
          onReset={() => reset('toastDoNotDisturb')}
        >
          <Toggle
            checked={settings.toastDoNotDisturb}
            onChange={(value) => patch({ toastDoNotDisturb: value })}
          />
        </Row>
      </Panel>
    </>
  )
}
