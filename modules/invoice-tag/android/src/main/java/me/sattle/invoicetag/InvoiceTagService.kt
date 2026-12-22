package me.sattle.invoicetag

import android.nfc.cardemulation.HostApduService
import android.os.Bundle

/** Where Android sends a reader's commands: InvoiceTag answers them. */
class InvoiceTagService : HostApduService() {
  override fun processCommandApdu(commandApdu: ByteArray, extras: Bundle?): ByteArray = InvoiceTag.answer(commandApdu)

  override fun onDeactivated(reason: Int) = InvoiceTag.deselect()
}
