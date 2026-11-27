import { Modal } from './ui'
import { ContentBrowser } from './ContentBrowser'
import type { ContentType, Instance } from '@shared/types'

export function BrowseModal({
  open,
  onClose,
  instance,
  initialType = 'mod',
  onInstalled
}: {
  open: boolean
  onClose: () => void
  instance: Instance
  initialType?: ContentType
  onInstalled?: () => void
}): React.JSX.Element {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={
        <span>
          Add content to <span className="text-accent">{instance.name}</span>
        </span>
      }
      subtitle={`Filters pre-applied: Minecraft ${instance.mcVersion} · ${instance.loader}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}`}
      fullScreen
    >
      <div className="h-full min-h-0">
        <ContentBrowser instance={instance} initialType={initialType} onInstalled={onInstalled} compact />
      </div>
    </Modal>
  )
}
