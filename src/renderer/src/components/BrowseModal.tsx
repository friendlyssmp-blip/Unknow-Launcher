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
      size="xl"
      footer={
        <div className="flex justify-end">
          <Button variant="primary" className="h-11 rounded-[12px] px-[18px] text-[14px]" onClick={onClose}>
            Done
          </Button>
        </div>
      }
    >
      <div className="h-[62vh] min-h-0">
        <ContentBrowser instance={instance} initialType={initialType} onInstalled={onInstalled} compact />
      </div>
    </Modal>
  )
}
