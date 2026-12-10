package expo.modules.depthifynative

import android.graphics.Bitmap
import android.graphics.Color
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sqrt

/**
 * Offline wallpaper analysis for the AI suggestions. It reuses what the pipeline already produced:
 * the photo, the MiDaS depth map and the U²-Net subject mask, and reads them at a small size (fast, < 100 ms).
 *
 * Returns plain numbers; the suggestions themselves are made in src/aiSuggest.ts so the app can show why.
 */
object WallpaperAnalyzer {
  private const val W = 96

  fun analyze(sourcePath: String, depthPath: String?, maskPath: String?): Map<String, Any?> {
    val src = ImageIO.load(sourcePath)
    val h = max(8, (src.height * W.toFloat() / src.width).toInt())
    val px = pixels(src, W, h)
    src.recycle()
    val depth = depthPath?.let { ImageIO.loadOrNull(it) }?.let { gray(it, W, h) }
    val mask = maskPath?.let { ImageIO.loadOrNull(it) }?.let { gray(it, W, h) }
    val n = W * h

    // ---- colours ----
    val hsv = FloatArray(3)
    val luma = FloatArray(n)
    var lumaSum = 0.0
    var satSum = 0.0
    val hueWeight = DoubleArray(12) // 30° bins, weighted by saturation
    var green = 0; var blue = 0; var warm = 0
    val bins = HashMap<Int, Int>()
    for (i in 0 until n) {
      val c = px[i]
      val l = (0.2126f * Color.red(c) + 0.7152f * Color.green(c) + 0.0722f * Color.blue(c)) / 255f
      luma[i] = l
      lumaSum += l
      Color.colorToHSV(c, hsv)
      satSum += hsv[1]
      if (hsv[1] > 0.22f && hsv[2] > 0.15f) {
        hueWeight[((hsv[0] / 30f).toInt()).coerceIn(0, 11)] += hsv[1].toDouble()
        when {
          hsv[0] in 70f..170f -> green++
          hsv[0] in 180f..255f -> blue++
          hsv[0] < 50f || hsv[0] > 330f -> warm++
        }
      }
      val key = ((c shr 20) and 0xF shl 8) or ((c shr 12) and 0xF shl 4) or ((c shr 4) and 0xF)
      bins[key] = (bins[key] ?: 0) + 1
    }
    val dominant = bins.entries.sortedByDescending { it.value }.take(12)
      .fold(mutableListOf<Pair<Int, Int>>()) { acc, e ->
        val r = ((e.key shr 8) and 0xF) * 17; val g = ((e.key shr 4) and 0xF) * 17; val b = (e.key and 0xF) * 17
        val col = Color.rgb(r, g, b)
        val same = acc.indexOfFirst { colorDist(it.first, col) < 60 }
        if (same >= 0) acc[same] = acc[same].first to (acc[same].second + e.value) else acc += col to e.value
        acc
      }.sortedByDescending { it.second }.take(5)
      .map { mapOf("color" to hex(it.first), "share" to it.second.toDouble() / n) }
    val topHue = hueWeight.indices.maxByOrNull { hueWeight[it] } ?: 0
    val saturated = hueWeight.sum() / n

    // ---- detail (busy vs calm) ----
    val grad = FloatArray(n)
    var gradSum = 0.0
    for (y in 1 until h - 1) for (x in 1 until W - 1) {
      val i = y * W + x
      val g = abs(luma[i + 1] - luma[i - 1]) + abs(luma[i + W] - luma[i - W])
      grad[i] = g; gradSum += g
    }

    // ---- subject ----
    var subj = 0; var top = h; var bottom = -1; var minX = W; var maxX = -1
    if (mask != null) for (y in 0 until h) for (x in 0 until W) {
      if (mask[y * W + x] > 0.5f) {
        subj++
        top = min(top, y); bottom = max(bottom, y); minX = min(minX, x); maxX = max(maxX, x)
      }
    }
    val coverage = subj.toDouble() / n
    val hasSubject = coverage > 0.03 && bottom >= top
    val subjW = if (hasSubject) (maxX - minX + 1).toDouble() / W else 0.0
    val subjH = if (hasSubject) (bottom - top + 1).toDouble() / h else 0.0

    // ---- depth ----
    var depthRange = 0.0; var depthMean = 0.0
    if (depth != null) {
      val sorted = depth.copyOf().also { it.sort() }
      depthRange = (sorted[(n * 0.9).toInt().coerceAtMost(n - 1)] - sorted[(n * 0.1).toInt()]).toDouble()
      depthMean = depth.average()
    }

    // ---- best clock area: a calm band, ideally with the subject's head tucked into its lower part ----
    val bandH = max(4, (h * 0.13f).toInt())
    val x0 = (W * 0.1f).toInt(); val x1 = (W * 0.9f).toInt()
    var best = -1.0; var bestY = (h * 0.12f).toInt(); var bestLuma = 0.5; var bestOcc = 0.0
    var y = (h * 0.05f).toInt()
    while (y + bandH < h * 0.68f) {
      var g = 0.0; var l = 0.0; var occ = 0.0; var cnt = 0
      for (yy in y until y + bandH) for (xx in x0 until x1) {
        val i = yy * W + xx
        g += grad[i]; l += luma[i]; cnt++
        if (mask != null && mask[i] > 0.5f) occ++
      }
      g /= cnt; l /= cnt; occ /= cnt
      val calm = 1.0 - min(1.0, g / 0.25)
      // depth effect looks best when the subject covers ~15-45% of the clock
      val occScore = if (!hasSubject) 0.0 else if (occ in 0.12..0.5) 1.0 else if (occ < 0.12) occ / 0.12 * 0.6 else max(0.0, 1.0 - (occ - 0.5) * 2.5)
      val high = 1.0 - y.toDouble() / h // prefer the upper part of the screen
      val score = calm * 0.45 + occScore * 0.4 + high * 0.15
      if (score > best) { best = score; bestY = y; bestLuma = l; bestOcc = occ }
      y += max(1, h / 50)
    }

    return mapOf(
      "brightness" to lumaSum / n,
      "saturation" to satSum / n,
      "colorfulness" to saturated,
      "dominant" to dominant,
      "hue" to topHue * 30 + 15,
      "greenShare" to green.toDouble() / n,
      "blueShare" to blue.toDouble() / n,
      "warmShare" to warm.toDouble() / n,
      "detail" to gradSum / n,
      "subject" to mapOf(
        "present" to hasSubject,
        "coverage" to coverage,
        "top" to if (hasSubject) top.toDouble() / h else 0.0,
        "bottom" to if (hasSubject) (bottom + 1).toDouble() / h else 0.0,
        "centerX" to if (hasSubject) (minX + maxX + 1) / 2.0 / W else 0.5,
        "width" to subjW,
        "height" to subjH
      ),
      "depth" to mapOf("range" to depthRange, "mean" to depthMean, "available" to (depth != null)),
      "clockArea" to mapOf(
        "y" to bestY.toDouble() / h,
        "height" to bandH.toDouble() / h,
        "brightness" to bestLuma,
        "occlusion" to bestOcc
      )
    )
  }

  private fun pixels(b: Bitmap, w: Int, h: Int): IntArray {
    val s = Bitmap.createScaledBitmap(b, w, h, true)
    val px = IntArray(w * h)
    s.getPixels(px, 0, w, 0, 0, w, h)
    if (s !== b) s.recycle()
    return px
  }

  private fun gray(b: Bitmap, w: Int, h: Int): FloatArray {
    val px = pixels(b, w, h)
    b.recycle()
    return FloatArray(px.size) { Color.red(px[it]) / 255f }
  }

  private fun colorDist(a: Int, b: Int): Double {
    val dr = (Color.red(a) - Color.red(b)).toDouble()
    val dg = (Color.green(a) - Color.green(b)).toDouble()
    val db = (Color.blue(a) - Color.blue(b)).toDouble()
    return sqrt(dr * dr + dg * dg + db * db)
  }

  private fun hex(c: Int) = String.format("#%06X", 0xFFFFFF and c)
}
