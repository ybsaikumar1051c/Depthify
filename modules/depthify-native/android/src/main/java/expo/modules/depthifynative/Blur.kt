package expo.modules.depthifynative

import android.graphics.Bitmap
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Fast, dependency-free blur: downscale, three box-blur passes (≈ gaussian), and let the renderer
 * upscale the small result with bilinear filtering. Done once per layer when the wallpaper loads,
 * never per frame.
 */
object Blur {
  /** @param amount 0..1 (0 = untouched, 1 = very soft) */
  fun soften(src: Bitmap, amount: Float): Bitmap {
    if (amount <= 0.01f) return src
    // Blur radius grows with the amount (≈ 3.5% of the width at full), like the in-app preview's
    // blurRadius: a small amount must stay a small blur, not a big jump in softness.
    val radius = amount * 0.035f * src.width
    if (radius < 1.5f) return src
    // shrink only as much as needed to keep each box pass ~3 px wide
    val factor = max(1f, radius / 3f)
    val w = max(8, (src.width / factor).roundToInt())
    val h = max(8, (src.height / factor).roundToInt())
    val small = Bitmap.createScaledBitmap(src, w, h, true).let {
      if (it.config == Bitmap.Config.ARGB_8888 && it.isMutable && it !== src) it else it.copy(Bitmap.Config.ARGB_8888, true)
    }
    val r = max(1, (radius / factor).roundToInt())
    val px = IntArray(w * h)
    small.getPixels(px, 0, w, 0, 0, w, h)
    val tmp = IntArray(w * h)
    repeat(3) {
      pass(px, tmp, w, h, r, horizontal = true)
      pass(tmp, px, w, h, r, horizontal = false)
    }
    small.setPixels(px, 0, w, 0, 0, w, h)
    return small
  }

  /** One running-sum box blur pass over ARGB pixels (edges clamped). */
  private fun pass(src: IntArray, dst: IntArray, w: Int, h: Int, r: Int, horizontal: Boolean) {
    val len = if (horizontal) w else h
    val lines = if (horizontal) h else w
    val div = 2 * r + 1
    for (line in 0 until lines) {
      fun idx(i: Int): Int {
        val c = i.coerceIn(0, len - 1)
        return if (horizontal) line * w + c else c * w + line
      }
      var sa = 0; var sr = 0; var sg = 0; var sb = 0
      for (i in -r..r) {
        val p = src[idx(i)]
        sa += p ushr 24; sr += (p shr 16) and 0xFF; sg += (p shr 8) and 0xFF; sb += p and 0xFF
      }
      for (i in 0 until len) {
        dst[idx(i)] = ((sa / div) shl 24) or ((sr / div) shl 16) or ((sg / div) shl 8) or (sb / div)
        val out = src[idx(i - r)]
        val inn = src[idx(i + r + 1)]
        sa += (inn ushr 24) - (out ushr 24)
        sr += ((inn shr 16) and 0xFF) - ((out shr 16) and 0xFF)
        sg += ((inn shr 8) and 0xFF) - ((out shr 8) and 0xFF)
        sb += (inn and 0xFF) - (out and 0xFF)
      }
    }
  }
}
