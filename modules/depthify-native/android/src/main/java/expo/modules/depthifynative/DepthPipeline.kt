package expo.modules.depthifynative

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BlurMaskFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.Path
import org.json.JSONArray
import java.io.File
import kotlin.math.exp
import kotlin.math.hypot
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Offline AI pipeline:
 *   photo -> depth map (MiDaS)  -> mid-depth layer
 *         -> subject mask (U2-Netp, refined with depth) -> subject cut-out
 * Every output is a PNG in the project folder so React Native can display it with <Image>.
 * If a model is missing, a heuristic fallback keeps the app usable.
 */
class DepthPipeline(private val context: Context) {

  private val depthModel = OnnxModel(context, "models/depth.onnx", 256)
  private val segmentModel = OnnxModel(context, "models/segment.onnx", 320)

  fun modelStatus() = mapOf(
    "depth" to depthModel.isAvailable(),
    "segmentation" to segmentModel.isAvailable()
  )

  fun process(uri: String, maxSide: Int): Map<String, Any?> {
    val projectDir = File(context.filesDir, "depthify/projects/${System.currentTimeMillis()}").apply { mkdirs() }
    val source = ImageIO.decode(context, uri, maxSide)
    val w = source.width
    val h = source.height
    ImageIO.saveJpeg(source, File(projectDir, "source.jpg"))

    // 1) Depth (0 = far, 1 = near)
    val depthOut = depthModel.run(source)
    val depth: FloatArray = depthOut?.let { upscale(it.values, it.width, it.height, w, h) } ?: heuristicDepth(w, h)
    val depthBmp = ImageIO.grayBitmap(depth, w, h)
    ImageIO.savePng(depthBmp, File(projectDir, "depth.png"))

    // 2) Subject mask (0 = background, 1 = subject)
    val segOut = segmentModel.run(source)
    val mask: FloatArray = segOut?.let { upscale(it.values, it.width, it.height, w, h) } ?: maskFromDepth(depth)
    if (segOut != null) refineWithDepth(mask, depth)
    val maskBmp = ImageIO.grayBitmap(mask, w, h)
    val maskFile = ImageIO.savePng(maskBmp, File(projectDir, "mask_0.png"))

    // 3) Layers
    val fgFile = ImageIO.savePng(cutout(source, ImageIO.grayValues(maskBmp)), File(projectDir, "fg_0.png"))
    val midFile = ImageIO.savePng(midLayer(source, depth), File(projectDir, "mid.png"))

    depthBmp.recycle(); maskBmp.recycle(); source.recycle()
    return mapOf(
      "projectDir" to projectDir.absolutePath,
      "width" to w,
      "height" to h,
      "source" to File(projectDir, "source.jpg").absolutePath,
      "depth" to File(projectDir, "depth.png").absolutePath,
      "mask" to maskFile.absolutePath,
      "foreground" to fgFile.absolutePath,
      "mid" to midFile.absolutePath,
      "depthModel" to if (depthOut != null) "midas-small" else "fallback",
      "segmentationModel" to if (segOut != null) "u2netp" else "fallback"
    )
  }

  /**
   * Applies brush/erase strokes to the mask and rebuilds the subject cut-out.
   * strokesJson: [{ "mode": "brush"|"erase", "size": 0..1 (fraction of width), "points": [x0,y0,x1,y1,...] (0..1) }]
   */
  fun applyStrokes(projectDir: String, maskPath: String, strokesJson: String): Map<String, Any?> {
    val mask = ImageIO.load(maskPath)
    val canvas = Canvas(mask)
    val strokes = JSONArray(strokesJson)
    for (i in 0 until strokes.length()) {
      val s = strokes.getJSONObject(i)
      val pts = s.getJSONArray("points")
      if (pts.length() < 2) continue
      val width = (s.optDouble("size", 0.05) * mask.width).toFloat().coerceAtLeast(2f)
      val hardness = s.optDouble("hardness", 0.7).toFloat().coerceIn(0f, 1f)
      val paint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
        color = if (s.optString("mode") == "erase") Color.BLACK else Color.WHITE
        style = Paint.Style.STROKE
        strokeCap = Paint.Cap.ROUND
        strokeJoin = Paint.Join.ROUND
        strokeWidth = width
        val blur = width * 0.5f * (1f - hardness)
        if (blur >= 1f) maskFilter = BlurMaskFilter(blur, BlurMaskFilter.Blur.NORMAL)
      }
      val path = Path()
      path.moveTo(pts.getDouble(0).toFloat() * mask.width, pts.getDouble(1).toFloat() * mask.height)
      var j = 2
      while (j + 1 < pts.length()) {
        path.lineTo(pts.getDouble(j).toFloat() * mask.width, pts.getDouble(j + 1).toFloat() * mask.height)
        j += 2
      }
      if (pts.length() == 2) path.lineTo(pts.getDouble(0).toFloat() * mask.width + 0.1f, pts.getDouble(1).toFloat() * mask.height)
      canvas.drawPath(path, paint)
    }
    val stamp = System.currentTimeMillis()
    val newMask = ImageIO.savePng(mask, File(projectDir, "mask_$stamp.png"))
    mask.recycle()
    val fg = rebuildForeground(projectDir, newMask.absolutePath)
    return mapOf("mask" to newMask.absolutePath, "foreground" to fg)
  }

  fun rebuildForeground(projectDir: String, maskPath: String): String {
    val source = ImageIO.load(File(projectDir, "source.jpg").absolutePath)
    val mask = ImageIO.load(maskPath)
    val scaledMask = if (mask.width != source.width || mask.height != source.height)
      Bitmap.createScaledBitmap(mask, source.width, source.height, true) else mask
    val out = cutout(source, ImageIO.grayValues(scaledMask))
    // Unique name so React Native's image cache never shows a stale cut-out.
    val file = ImageIO.savePng(out, File(projectDir, "fg_${System.currentTimeMillis()}.png"))
    source.recycle(); mask.recycle(); out.recycle()
    return file.absolutePath
  }

  // ---------- image ops ----------

  private fun cutout(source: Bitmap, alpha: IntArray): Bitmap {
    val w = source.width
    val h = source.height
    val px = IntArray(w * h)
    source.getPixels(px, 0, w, 0, 0, w, h)
    for (i in px.indices) px[i] = (alpha[i] shl 24) or (px[i] and 0x00FFFFFF)
    return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(px, 0, w, 0, 0, w, h) }
  }

  /** Pixels nearer than the median depth, with a soft edge: gives the 3D parallax a middle plane. */
  private fun midLayer(source: Bitmap, depth: FloatArray): Bitmap {
    val sorted = depth.copyOf().apply { sort() }
    val median = sorted[sorted.size / 2]
    val w = source.width
    val h = source.height
    val px = IntArray(w * h)
    source.getPixels(px, 0, w, 0, 0, w, h)
    for (i in px.indices) {
      val a = (((depth[i] - median) / 0.08f) + 0.5f).coerceIn(0f, 1f)
      px[i] = ((a * 255f).roundToInt() shl 24) or (px[i] and 0x00FFFFFF)
    }
    return Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).apply { setPixels(px, 0, w, 0, 0, w, h) }
  }

  /** Bilinear upscale of a low-res model output to the photo size. */
  private fun upscale(src: FloatArray, sw: Int, sh: Int, dw: Int, dh: Int): FloatArray {
    val out = FloatArray(dw * dh)
    val sx = (sw - 1).toFloat() / max(1, dw - 1)
    val sy = (sh - 1).toFloat() / max(1, dh - 1)
    for (y in 0 until dh) {
      val fy = y * sy
      val y0 = fy.toInt().coerceIn(0, sh - 1)
      val y1 = (y0 + 1).coerceAtMost(sh - 1)
      val ty = fy - y0
      for (x in 0 until dw) {
        val fx = x * sx
        val x0 = fx.toInt().coerceIn(0, sw - 1)
        val x1 = (x0 + 1).coerceAtMost(sw - 1)
        val tx = fx - x0
        val top = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx
        val bot = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx
        out[y * dw + x] = top * (1 - ty) + bot * ty
      }
    }
    return out
  }

  /** Sharpen U2-Net's soft saliency into a clean matte, nudged by depth so far-away clutter drops out. */
  private fun refineWithDepth(mask: FloatArray, depth: FloatArray) {
    for (i in mask.indices) {
      val m = mask[i] * (0.75f + 0.25f * depth[i])
      mask[i] = (1f / (1f + exp(-14f * (m - 0.5f))))
    }
  }

  /** Fallback when no depth model is bundled: lower + central parts of a photo are usually nearer. */
  private fun heuristicDepth(w: Int, h: Int): FloatArray {
    val out = FloatArray(w * h)
    val cx = w / 2f
    val cy = h * 0.55f
    val maxD = hypot(cx, cy)
    for (y in 0 until h) for (x in 0 until w) {
      val centre = 1f - (hypot(x - cx, y - cy) / maxD)
      out[y * w + x] = (0.55f * (y.toFloat() / h) + 0.45f * centre).coerceIn(0f, 1f)
    }
    return out
  }

  /** Fallback when no segmentation model is bundled: nearest ~30% of the depth map becomes the subject. */
  private fun maskFromDepth(depth: FloatArray): FloatArray {
    val sorted = depth.copyOf().apply { sort() }
    val t = sorted[(sorted.size * 0.70f).toInt().coerceAtMost(sorted.size - 1)]
    return FloatArray(depth.size) { i -> (((depth[i] - t) / 0.05f) + 0.5f).coerceIn(0f, 1f) }
  }
}
