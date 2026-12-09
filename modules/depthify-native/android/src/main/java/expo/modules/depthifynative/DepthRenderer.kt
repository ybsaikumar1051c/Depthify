package expo.modules.depthifynative

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.RectF
import java.util.Date
import kotlin.math.max

/**
 * Draws the depth wallpaper:
 *   background (blur) -> mid layer (half blur) -> CLOCK -> subject shadow -> subject  [-> clock again, partly]
 * Because the subject is drawn after the clock, the clock appears to sit *behind* the person/object.
 * The optional second clock pass (opacity = 1 - overlap) lets users choose how much the subject covers it.
 * Each layer moves by a different amount with tilt / touch (3D parallax), and zooms by a different amount
 * on wake (3D zoom), so near things move more than far things.
 */
class DepthRenderer(
  context: Context,
  private val background: Bitmap,
  private val mid: Bitmap?,
  private val subject: Bitmap?,
  config: WallpaperConfig
) {
  companion object {
    /** How much each layer moves relative to the max shift. Far = small, near = large. Mirror: src/clockStyles.ts */
    const val F_BACKGROUND = 0.25f
    const val F_MID = 0.55f
    const val F_CLOCK = 0.45f
    const val F_SUBJECT = 1.0f
    const val OVERSCAN = 1.08f
    const val MAX_SHIFT = 0.035f // fraction of screen width at full tilt
    /** Max extra scale of the nearest layer at the start of the wake zoom. */
    const val ZOOM_MAX = 0.14f
  }

  var config: WallpaperConfig = config
    set(value) {
      if (value.depth.blur != field.depth.blur) { bgSoft = null; midSoft = null }
      field = value
    }

  private val clock = ClockRenderer(context)
  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val shadowPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG).apply {
    colorFilter = PorterDuffColorFilter(Color.BLACK, PorterDuff.Mode.SRC_IN)
  }
  private val dimPaint = Paint()
  private val rect = RectF()

  // Derived layers, computed once (not per frame).
  private var bgSoft: Bitmap? = null
  private var midSoft: Bitmap? = null
  private val subjectShadow: Bitmap? by lazy { subject?.let { Blur.soften(it, 0.35f) } }

  private fun bg(): Bitmap {
    val b = config.depth.blur
    if (b <= 0.01f) return background
    return bgSoft ?: Blur.soften(background, b).also { bgSoft = it }
  }

  private fun midLayer(): Bitmap? {
    val m = mid ?: return null
    val b = config.depth.blur * 0.5f
    if (b <= 0.01f) return m
    return midSoft ?: Blur.soften(m, b).also { midSoft = it }
  }

  fun draw(
    canvas: Canvas, w: Int, h: Int, tiltX: Float, tiltY: Float, now: Date,
    drawClock: Boolean = true, anim: AnimState? = null
  ) {
    canvas.drawColor(Color.BLACK)
    val over = if (config.parallax) OVERSCAN else 1f
    // cover-fit, then the user's zoom / pan (mirror: photoRect() in src/clockLayout.ts)
    val scale = max(w.toFloat() / background.width, h.toFloat() / background.height) * over * config.imageScale
    val dw = background.width * scale
    val dh = background.height * scale
    val left = (w - dw) / 2f + config.imageX * w
    val top = (h - dh) / 2f + config.imageY * h
    val shift = if (config.parallax) w * MAX_SHIFT * config.parallaxStrength else 0f
    val sx = tiltX * shift
    val sy = tiltY * shift
    val cx = w / 2f
    val cy = h / 2f

    // 3D zoom on wake: every layer starts zoomed in by an amount proportional to its depth factor.
    val zoomIn = if (anim != null && config.depth.zoom > 0f) {
      config.depth.zoom * ZOOM_MAX * (1f - AnimFx.easeOut(anim.sceneT))
    } else 0f

    fun place(f: Float, dx: Float = 0f, dy: Float = 0f) {
      val k = 1f + zoomIn * f
      val l = cx + (left + sx * f + dx - cx) * k
      val t = cy + (top + sy * f + dy - cy) * k
      rect.set(l, t, l + dw * k, t + dh * k)
    }

    fun layer(b: Bitmap?, f: Float) {
      if (b == null) return
      place(f)
      canvas.drawBitmap(b, null, rect, bitmapPaint)
    }

    fun clockPass(alpha: Float) {
      canvas.save()
      val kc = 1f + zoomIn * F_CLOCK
      canvas.scale(kc, kc, cx, cy)
      clock.draw(canvas, w, h, config, now, sx * F_CLOCK, sy * F_CLOCK, alpha, anim)
      canvas.restore()
    }

    layer(bg(), F_BACKGROUND)
    layer(midLayer(), F_MID)
    if (config.dim > 0f) {
      dimPaint.color = Color.argb((config.dim * 255).toInt(), 0, 0, 0)
      canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), dimPaint)
    }
    if (drawClock) clockPass(1f)

    // Subject shadow: a soft dark silhouette, offset down/right, falling on the clock and background.
    val shadow = config.depth.shadow
    val sh = subjectShadow
    if (shadow > 0.01f && sh != null) {
      place(F_SUBJECT, w * 0.012f, w * 0.022f)
      shadowPaint.alpha = (shadow * 200).toInt().coerceIn(0, 255)
      canvas.drawBitmap(sh, null, rect, shadowPaint)
    }
    layer(subject, F_SUBJECT)

    var front = 1f - config.clock.overlap
    // "Depth reveal": the clock starts in front of the subject and sinks behind it.
    if (anim != null && anim.clockType == "depth") front = max(front, AnimFx.depthFront(anim.clockT))
    if (drawClock && front > 0.003f) clockPass(front)
  }
}
