package expo.modules.depthifynative

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.net.Uri
import java.io.File
import java.io.FileOutputStream
import kotlin.math.max
import kotlin.math.roundToInt

/** Bitmap decode/encode helpers. All bitmaps returned are mutable ARGB_8888. */
object ImageIO {

  fun toUri(pathOrUri: String): Uri =
    if (pathOrUri.startsWith("/")) Uri.fromFile(File(pathOrUri)) else Uri.parse(pathOrUri)

  fun toPath(pathOrUri: String): String =
    if (pathOrUri.startsWith("file://")) Uri.parse(pathOrUri).path!! else pathOrUri

  /** Decodes a gallery/content/file URI, honouring EXIF rotation, downscaled so the long side <= maxSide. */
  fun decode(context: Context, pathOrUri: String, maxSide: Int): Bitmap {
    val source = ImageDecoder.createSource(context.contentResolver, toUri(pathOrUri))
    val bmp = ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
      val w = info.size.width
      val h = info.size.height
      val scale = minOf(1f, maxSide.toFloat() / max(w, h))
      if (scale < 1f) decoder.setTargetSize((w * scale).roundToInt(), (h * scale).roundToInt())
      decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
      decoder.isMutableRequired = true
    }
    return ensureArgb(bmp)
  }

  fun load(path: String): Bitmap {
    val opts = BitmapFactory.Options().apply {
      inPreferredConfig = Bitmap.Config.ARGB_8888
      inMutable = true
    }
    return BitmapFactory.decodeFile(toPath(path), opts)
      ?: throw IllegalArgumentException("Cannot decode image: $path")
  }

  fun loadOrNull(path: String?): Bitmap? =
    if (path.isNullOrEmpty() || !File(toPath(path)).exists()) null else load(path)

  fun savePng(bitmap: Bitmap, file: File): File {
    file.parentFile?.mkdirs()
    FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    return file
  }

  fun saveJpeg(bitmap: Bitmap, file: File, quality: Int = 95): File {
    file.parentFile?.mkdirs()
    FileOutputStream(file).use { bitmap.compress(Bitmap.CompressFormat.JPEG, quality, it) }
    return file
  }

  private fun ensureArgb(bmp: Bitmap): Bitmap =
    if (bmp.config == Bitmap.Config.ARGB_8888 && bmp.isMutable) bmp
    else bmp.copy(Bitmap.Config.ARGB_8888, true).also { bmp.recycle() }

  /** Grayscale bitmap (R=G=B=value, opaque) from values in 0..1. */
  fun grayBitmap(values: FloatArray, w: Int, h: Int): Bitmap {
    val px = IntArray(w * h) { i ->
      val v = (values[i].coerceIn(0f, 1f) * 255f).roundToInt()
      (0xFF shl 24) or (v shl 16) or (v shl 8) or v
    }
    return Bitmap.createBitmap(px, w, h, Bitmap.Config.ARGB_8888).copy(Bitmap.Config.ARGB_8888, true)
  }

  /** Reads the red channel of a grayscale bitmap as 0..255 ints. */
  fun grayValues(bmp: Bitmap): IntArray {
    val px = IntArray(bmp.width * bmp.height)
    bmp.getPixels(px, 0, bmp.width, 0, 0, bmp.width, bmp.height)
    for (i in px.indices) px[i] = (px[i] shr 16) and 0xFF
    return px
  }
}
