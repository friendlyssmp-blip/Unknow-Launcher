import { ImagePlus, X } from 'lucide-react'
import { useApp } from '../../store'
import { Button, Segmented, Toggle } from '../../components/ui'
import { THEME_ORDER, THEME_PRESETS } from '../../lib/theme'
import { cn } from '../../lib/utils'
import { Note, Panel, Row, SectionHeader, Slider, type SectionProps } from './parts'

const CUSTOM_SWATCH = 'conic-gradient(from 210deg, #3560E0, #4C7DFF, #7FA2FF, #6C7BFF, #3560E0)'

export function AppearanceSection({ settings, patch, reset }: SectionProps): React.JSX.Element {
  const { toast } = useApp()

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
        <Row
          id="appearance-accent"
          title="Custom accent"
          description="Used by the Custom theme. Hover, pressed and the lighter highlight are derived from it."
          onReset={() => reset('accent')}
        >
          <label className="flex h-8 cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-2 text-[10.5px] text-neutral-400">
            {settings.accent.toUpperCase()}
            <input
              type="color"
              value={settings.accent}
              onChange={(event) => patch({ theme: 'custom', accent: event.target.value })}
              className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
              aria-label="Custom accent colour"
            />
          </label>
        </Row>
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
          id="appearance-bg-saver"
          title="Reduce the background automatically"
          description="If the frame rate stays under 40, the stars and auroras freeze until it recovers."
          onReset={() => reset('backgroundAutoSaver')}
        >
          <Toggle
            checked={settings.backgroundAutoSaver}
            onChange={(value) => patch({ backgroundAutoSaver: value })}
          />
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
        description="A slow night sky. Every animated layer stops when the window is in the background."
        onReset={() => {
          reset('moonEnabled')
          reset('starDensity')
          reset('starBrightness')
          reset('backgroundIntensity')
        }}
      >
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
          id="appearance-star-brightness"
          title="Star brightness"
          description="Intensity of each star core and its halo."
          onReset={() => reset('starBrightness')}
        >
          <Slider
            value={settings.starBrightness}
            min={0.4}
            max={1.4}
            step={0.05}
            onChange={(value) => patch({ starBrightness: value })}
            label="Star brightness"
          />
        </Row>
        <Row
          id="appearance-static-background"
          title="Static background"
          description="Keeps the stars, moon and auroras still."
          onReset={() => reset('staticBackground')}
        >
          <Toggle checked={settings.staticBackground} onChange={(value) => patch({ staticBackground: value })} />
        </Row>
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
          id="appearance-background-image"
          title="Custom background"
          description="Image, GIF or WebP behind the stars. Blurred and dimmed."
          onReset={() => reset('backgroundImage')}
        >
          <div className="flex gap-2">
            <Button variant="secondary" size="sm" onClick={() => void pickImage()}>
              <ImagePlus size={12} /> Pick image
            </Button>
            {settings.backgroundImage && (
              <Button variant="ghost" size="sm" onClick={() => patch({ backgroundImage: null })}>
                <X size={12} /> Clear
              </Button>
            )}
          </div>
        </Row>
        <Note>The star count follows the window area, so a large screen gets a wider sky instead of bigger dots.</Note>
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
          description="Turns off the intro motion, tilt, ripples and background movement. Follows the system setting too."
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
    </>
  )
}
