package expo.modules.depthifynative

import android.content.Context
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import java.util.Date
import kotlin.math.max

/**
 * Draws the depth wallpaper:  background -> mid-depth layer -> CLOCK -> subject  [-> clock again, partly].
 * Because the subject is drawn after the clock, the clock appears to sit *behind* the person/object.
 * The optional second clock pass (opacity = 1 - overlap) lets users choose how much the subject covers it.
 * Each layer moves by a different amount with tilt (3D parallax).
 */
class DepthRenderer(
  context: Context,
  private val background: Bitmap,
  private val mid: Bitmap?,
  private val subject: Bitmap?,
  var config: WallpaperConfig
) {
  companion object {
    /** How much each layer moves relative to the max shift. Far = small, near = large. Mirror: src/clockStyles.ts */
    const val F_BACKGROUND = 0.25f
    const val F_MID = 0.55f
    const val F_CLOCK = 0.45f
    const val F_SUBJECT = 1.0f
    const val OVERSCAN = 1.08f
    const val MAX_SHIFT = 0.035f // fraction of screen width at full tilt
  }

  private val clock = ClockRenderer(context)
  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val dimPaint = Paint()
  private val rect = RectF()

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

    fun layer(b: Bitmap?, f: Float) {
      if (b == null) return
      rect.set(left + sx * f, top + sy * f, left + sx * f + dw, top + sy * f + dh)
      canvas.drawBitmap(b, null, rect, bitmapPaint)
    }

    layer(background, F_BACKGROUND)
    layer(mid, F_MID)
    if (config.dim > 0f) {
      dimPaint.color = Color.argb((config.dim * 255).toInt(), 0, 0, 0)
      canvas.drawRect(0f, 0f, w.toFloat(), h.toFloat(), dimPaint)
    }
    if (drawClock) clock.draw(canvas, w, h, config, now, sx * F_CLOCK, sy * F_CLOCK, 1f, anim)
    layer(subject, F_SUBJECT)
    var front = 1f - config.clock.overlap
    // "Depth reveal": the clock starts in front of the subject and sinks behind it.
    if (anim != null && anim.clockType == "depth") front = max(front, AnimFx.depthFront(anim.clockT))
    if (drawClock && front > 0.003f) clock.draw(canvas, w, h, config, now, sx * F_CLOCK, sy * F_CLOCK, front, anim)
  }
}
