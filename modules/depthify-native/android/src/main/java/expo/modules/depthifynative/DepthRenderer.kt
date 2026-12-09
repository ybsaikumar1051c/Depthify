package expo.modules.depthifynative

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Typeface
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import kotlin.math.max

/**
 * Draws the depth wallpaper:  background  ->  mid-depth layer  ->  CLOCK  ->  subject.
 * Because the subject is drawn after the clock, the clock appears to sit *behind* the person/object
 * (the "clock overlap" depth effect). Each layer moves by a different amount with tilt (3D parallax).
 */
class DepthRenderer(
  private val background: Bitmap,
  private val mid: Bitmap?,
  private val subject: Bitmap?,
  var config: WallpaperConfig
) {
  companion object {
    /** How much each layer moves relative to the max shift. Far = small, near = large. */
    const val F_BACKGROUND = 0.25f
    const val F_MID = 0.55f
    const val F_CLOCK = 0.45f
    const val F_SUBJECT = 1.0f
    const val OVERSCAN = 1.08f
    const val MAX_SHIFT = 0.035f // fraction of screen width at full tilt
  }

  private val bitmapPaint = Paint(Paint.ANTI_ALIAS_FLAG or Paint.FILTER_BITMAP_FLAG)
  private val dimPaint = Paint()
  private val clockPaint = Paint(Paint.ANTI_ALIAS_FLAG).apply { textAlign = Paint.Align.CENTER }
  private val datePaint = Paint(Paint.ANTI_ALIAS_FLAG).apply {
    textAlign = Paint.Align.CENTER
    typeface = Typeface.create("sans-serif-medium", Typeface.NORMAL)
  }
  private val rect = RectF()

  fun draw(canvas: Canvas, w: Int, h: Int, tiltX: Float, tiltY: Float, now: Date, drawClock: Boolean = true) {
    canvas.drawColor(Color.BLACK)
    val over = if (config.parallax) OVERSCAN else 1f
    val scale = max(w.toFloat() / background.width, h.toFloat() / background.height) * over
    val dw = background.width * scale
    val dh = background.height * scale
    val left = (w - dw) / 2f
    val top = (h - dh) / 2f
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
    if (drawClock) drawClock(canvas, w, h, sx * F_CLOCK, sy * F_CLOCK, now)
    layer(subject, F_SUBJECT)
  }

  private fun drawClock(canvas: Canvas, w: Int, h: Int, dx: Float, dy: Float, now: Date) {
    val style = config.style
    val size = w * style.size * config.scale
    clockPaint.apply {
      typeface = Typeface.create(style.family, if (style.bold) Typeface.BOLD else Typeface.NORMAL)
      textSize = size
      color = config.color
      letterSpacing = style.letterSpacing
      if (style.outline) {
        this.style = Paint.Style.STROKE
        strokeWidth = size * 0.022f
      } else {
        this.style = Paint.Style.FILL
      }
    }
    val cx = w / 2f + dx
    var y = h * config.y + dy

    if (config.showDate) {
      datePaint.textSize = w * 0.045f
      datePaint.color = config.color
      y += datePaint.textSize
      canvas.drawText(SimpleDateFormat("EEE, d MMMM", Locale.getDefault()).format(now), cx, y, datePaint)
      y += datePaint.textSize * 0.35f
    }

    val hours = SimpleDateFormat(if (config.use24h) "HH" else "h", Locale.getDefault()).format(now)
    val minutes = SimpleDateFormat("mm", Locale.getDefault()).format(now)
    val fm = clockPaint.fontMetrics
    val lineH = (fm.descent - fm.ascent) * if (style.stacked) 0.78f else 1f
    y += -fm.ascent * (if (style.stacked) 0.85f else 0.92f)
    if (style.stacked) {
      canvas.drawText(hours, cx, y, clockPaint)
      canvas.drawText(minutes, cx, y + lineH, clockPaint)
    } else {
      canvas.drawText("$hours:$minutes", cx, y, clockPaint)
    }
  }
}
