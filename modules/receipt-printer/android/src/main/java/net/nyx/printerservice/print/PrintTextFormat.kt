package net.nyx.printerservice.print

import android.os.Parcel
import android.os.Parcelable

/**
 * A text's format, named by the service's interface (IPrinterService.aidl), whose methods must all
 * be there in their order. The app prints images only: it never sends one.
 */
class PrintTextFormat : Parcelable {
  override fun describeContents() = 0

  override fun writeToParcel(dest: Parcel, flags: Int) = throw UnsupportedOperationException()

  companion object {
    @JvmField
    val CREATOR = object : Parcelable.Creator<PrintTextFormat> {
      override fun createFromParcel(source: Parcel) = PrintTextFormat()

      override fun newArray(size: Int) = arrayOfNulls<PrintTextFormat>(size)
    }
  }
}
