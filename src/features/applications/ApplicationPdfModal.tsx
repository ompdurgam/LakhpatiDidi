import type { ApplicationDetail } from "@/api/types"
import { Modal } from "@/components/ui/Modal"
import { useTr } from "@/i18n/tr"

import { ApplicationDocument } from "./ApplicationDocument"
import { DocumentActions } from "./DocumentActions"

/**
 * On-screen preview of the application document with print / download.
 * The opener must also mount <PrintableApplication> for printing to work.
 */
export function ApplicationPdfModal({
  item,
  onClose,
}: {
  item: ApplicationDetail
  onClose: () => void
}) {
  const tr = useTr()
  return (
    <Modal
      eyebrow={tr("आवेदन पत्र")}
      title={item.id}
      onClose={onClose}
      className="application-pdf-modal"
      scrimClassName="application-pdf-scrim"
    >
      <div className="document-preview">
        <ApplicationDocument item={item} />
      </div>
      <DocumentActions code={item.id} />
    </Modal>
  )
}
