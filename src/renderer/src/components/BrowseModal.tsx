import { Modal, Button } from './ui'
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
      title={`Add content to ${instance.name}`}
      subtitle={`Minecraft ${instance.mcVersion} · ${instance.loader}${instance.loaderVersion ? ` ${instance.loaderVersion}` : ''}`}
      size="add"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="flex h-full min-h-0 flex-1 flex-col">
        <ContentBrowser instance={instance} initialType={initialType} onInstalled={onInstalled} compact />
      </div>
    </Modal>
  )
}
