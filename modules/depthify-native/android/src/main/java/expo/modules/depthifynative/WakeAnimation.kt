package expo.modules.depthifynative

import android.animation.Animator
import android.animation.AnimatorListenerAdapter
import android.animation.ValueAnimator
import android.graphics.Camera
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Matrix
import android.graphics.Paint
import android.graphics.PorterDuff
import android.graphics.PorterDuffColorFilter
import android.graphics.PorterDuffXfermode
import android.graphics.RadialGradient
import android.graphics.RectF
import android.graphics.Shader
import android.graphics.Typeface
import android.view.animation.LinearInterpolator
import kotlin.math.PI
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random

/** Wake-up animation ids. Mirror: ANIMATIONS in src/animations.ts */
object AnimIds {
  val ALL = listOf(
    "fade", "zoom", "slideUp", "slideDown", "flip", "blur", "glitch", "particle", "neon", "ripple",
    "rotate3d", "bounce", "typewriter", "cinematic", "depth", "shutter", "liquid", "elastic", "sweep", "matrix"
  )
}

/** Progress of a running wake animation: clock and date animate independently (each t in 0..1). */
data class AnimState(
  val clockType: String, val clockT: Float, val dateType: String, val dateT: Float, val seed: Int,
  /** progress of the whole wake (drives the 3D zoom) */
  val sceneT: Float = 0f
)

/**
 * Drives the wake animation with a single [ValueAnimator] on the main thread.
 * Starting a new one always cancels the previous one (no duplicate callbacks).
 *
 *  arm()  – screen went off: hold the clock hidden (t = 0) so the first frame after wake isn't a flash of the full clock
 *  play() – screen came on / wallpaper became visible: animate 0 -> 1, then [state] returns to null (plain clock)
 */
class WakeAnimator(private val onFrame: () -> Unit) {
  private var animator: ValueAnimator? = null
  var state: AnimState? = null
    private set
  val running: Boolean get() = animator?.isRunning == true
  val armed: Boolean get() = state != null && animator == null

  private fun pick(id: String, random: Boolean) =
    if (random || id == "random") AnimIds.ALL.random() else id

  /** @param scene also run when clock/date animations are off, for the 3D zoom */
  fun arm(cfg: AnimConfig, scene: Boolean = false) {
    cancel()
    if (!cfg.enabled && !scene) return
    state = if (cfg.enabled) AnimState(pick(cfg.clock, cfg.random), 0f, pick(cfg.date, cfg.random), 0f, Random.nextInt())
    else AnimState("none", 1f, "none", 1f, 0)
  }

  fun play(cfg: AnimConfig, scene: Boolean = false) {
    val picked = state
    cancel()
    if (!cfg.enabled && !scene) { onFrame(); return }
    val ct = if (!cfg.enabled) "none" else picked?.clockType ?: pick(cfg.clock, cfg.random)
    val dt = if (!cfg.enabled) "none" else picked?.dateType ?: pick(cfg.date, cfg.random)
    val seed = picked?.seed ?: Random.nextInt()
    val dur = cfg.duration.coerceAtLeast(100L).toFloat()
    val total = (cfg.duration + cfg.dateDelay).coerceAtLeast(100L)
    state = AnimState(ct, 0f, dt, 0f, seed, 0f)
    val a = ValueAnimator.ofFloat(0f, 1f)
    a.duration = total
    a.interpolator = LinearInterpolator()
    a.addUpdateListener { va ->
      if (animator !== va) return@addUpdateListener
      val ms = va.animatedFraction * total
      state = AnimState(ct, (ms / dur).coerceIn(0f, 1f), dt, ((ms - cfg.dateDelay) / dur).coerceIn(0f, 1f), seed, va.animatedFraction)
      onFrame()
    }
    a.addListener(object : AnimatorListenerAdapter() {
      override fun onAnimationEnd(animation: Animator) {
        if (animator !== animation) return
        animator = null
        state = null
        onFrame()
      }
    })
    animator = a
    a.start()
  }

  fun cancel() {
    animator?.let {
      animator = null
      it.removeAllUpdateListeners()
      it.removeAllListeners()
      it.cancel()
    }
    state = null
  }
}

/** The 20 effects. Each draws `content(alpha)` (the clock or the date) transformed for progress t. */
object AnimFx {
  private const val BIG = 100_000f
  private val cam = Camera()
  private val m = Matrix()
  private val p = Paint(Paint.ANTI_ALIAS_FLAG)
  private val layerPaint = Paint()
  private val r = RectF()

  fun easeOut(t: Float) = 1f - (1f - t).pow(3)
  fun easeInOut(t: Float) = (-(cos(PI * t) - 1) / 2).toFloat()
  private fun smooth(a: Float, b: Float, t: Float): Float {
    val x = ((t - a) / (b - a)).coerceIn(0f, 1f)
    return x * x * (3 - 2 * x)
  }
  private fun bounceOut(t: Float): Float {
    val n = 7.5625f; val d = 2.75f
    return when {
      t < 1 / d -> n * t * t
      t < 2 / d -> { val x = t - 1.5f / d; n * x * x + 0.75f }
      t < 2.5 / d -> { val x = t - 2.25f / d; n * x * x + 0.9375f }
      else -> { val x = t - 2.625f / d; n * x * x + 0.984375f }
    }
  }
  private fun elasticOut(t: Float): Float =
    if (t <= 0f) 0f else if (t >= 1f) 1f
    else (2.0.pow(-10.0 * t) * sin((t * 10 - 0.75) * (2 * PI / 3)) + 1).toFloat()

  private fun alpha(c: Int, a: Float) =
    Color.argb((255 * a).roundToInt().coerceIn(0, 255), Color.red(c), Color.green(c), Color.blue(c))

  /** For "depth": how much of the clock is still in front of the subject. */
  fun depthFront(t: Float) = 1f - easeOut(t)

  fun draw(canvas: Canvas, type: String, t: Float, box: RectF, color: Int, seed: Int, content: (Float) -> Unit) {
    if (t >= 1f || type == "none") { content(1f); return }
    if (t <= 0f) return
    val cx = box.centerX()
    val cy = box.centerY()
    val bw = max(1f, box.width())
    val bh = max(1f, box.height())
    val e = easeOut(t)
    when (type) {
      "fade" -> content(e)
      "zoom" -> scaled(canvas, 0.35f + 0.65f * e, cx, cy) { content(e) }
      "slideUp" -> moved(canvas, 0f, (1 - e) * bh * 1.4f) { content(e) }
      "slideDown" -> moved(canvas, 0f, -(1 - e) * bh * 1.4f) { content(e) }
      "flip" -> rotated3d(canvas, cx, cy, bw, (1 - e) * -90f, 0f) { content(min(1f, t * 2.5f)) }
      "rotate3d" -> rotated3d(canvas, cx, cy, bw, 0f, (1 - e) * 140f) { content(min(1f, t * 2.5f)) }
      "bounce" -> moved(canvas, 0f, -(1 - bounceOut(t)) * bh * 1.8f) { content(min(1f, t * 4f)) }
      "elastic" -> scaled(canvas, max(0.01f, 0.15f + 0.85f * elasticOut(t)), cx, cy) { content(min(1f, t * 4f)) }
      "blur" -> fakeBlur(canvas, (1 - e) * bh * 0.22f, e, content)
      "cinematic" -> {
        val k = easeInOut(t)
        scaled(canvas, 1.3f - 0.3f * k, cx, cy) { fakeBlur(canvas, (1 - k) * bh * 0.12f, k, content) }
      }
      "depth" -> scaled(canvas, 1.45f - 0.45f * e, cx, cy) { content(min(1f, t * 3f)) }
      "glitch" -> glitch(canvas, t, box, seed, content)
      "particle" -> particles(canvas, t, box, color, seed, content)
      "neon" -> neon(canvas, t, box, color, content)
      "ripple" -> {
        p.reset(); p.isAntiAlias = true; p.style = Paint.Style.STROKE; p.strokeWidth = bh * 0.025f
        for (k in 0..2) {
          val lt = ((t - k * 0.15f) / 0.7f).coerceIn(0f, 1f)
          if (lt <= 0f || lt >= 1f) continue
          p.color = alpha(color, (1 - lt) * 0.6f)
          canvas.drawCircle(cx, cy, easeOut(lt) * max(bw, bh) * 0.85f, p)
        }
        scaled(canvas, 0.85f + 0.15f * e, cx, cy) { content(e) }
      }
      "typewriter" -> {
        val steps = 9f
        val reveal = min(1f, floor(t * 1.12f * steps) / steps)
        val x = box.left + bw * reveal
        canvas.save(); canvas.clipRect(-BIG, -BIG, x, BIG); content(1f); canvas.restore()
        if (reveal < 1f && ((t * 14).toInt() % 2 == 0)) {
          p.reset(); p.style = Paint.Style.FILL; p.color = color
          canvas.drawRect(x, box.top, x + bh * 0.06f, box.bottom, p)
        }
      }
      "shutter" -> {
        val n = 6
        val bandH = bh * 1.2f / n
        val y0 = box.top - bh * 0.1f
        for (i in 0 until n) {
          val open = easeOut(((t - i * 0.06f) / 0.65f).coerceIn(0f, 1f))
          if (open <= 0f) continue
          val mid = y0 + bandH * (i + 0.5f)
          canvas.save(); canvas.clipRect(-BIG, mid - bandH * open / 2f, BIG, mid + bandH * open / 2f + 0.5f)
          content(1f); canvas.restore()
        }
      }
      "liquid" -> {
        val n = 24
        val sliceH = bh * 1.3f / n
        val y0 = box.top - bh * 0.15f
        val amp = (1 - e) * bw * 0.12f
        for (i in 0 until n) {
          val off = sin(i * 0.55f + t * 16f) * amp
          canvas.save(); canvas.clipRect(-BIG, y0 + i * sliceH, BIG, y0 + (i + 1) * sliceH + 0.5f)
          canvas.translate(off, 0f); content(e); canvas.restore()
        }
      }
      "sweep" -> {
        val k = easeInOut(t)
        val band = bw * 0.25f
        val x = box.left - band + (bw + band * 2) * k
        r.set(box.left - bw, box.top - bh, box.right + bw, box.bottom + bh)
        val s = canvas.saveLayer(r, null)
        canvas.clipRect(-BIG, -BIG, x, BIG)
        content(1f)
        p.reset()
        p.shader = LinearGradient(x - band, 0f, x, 0f, intArrayOf(Color.TRANSPARENT, Color.argb(235, 255, 255, 255), Color.TRANSPARENT), floatArrayOf(0f, 0.75f, 1f), Shader.TileMode.CLAMP)
        p.xfermode = PorterDuffXfermode(PorterDuff.Mode.SRC_ATOP)
        canvas.drawRect(r, p)
        canvas.restoreToCount(s)
      }
      "matrix" -> matrix(canvas, t, box, seed, content)
      else -> content(e)
    }
  }

  private inline fun scaled(canvas: Canvas, k: Float, cx: Float, cy: Float, block: () -> Unit) {
    canvas.save(); canvas.scale(k, k, cx, cy); block(); canvas.restore()
  }

  private inline fun moved(canvas: Canvas, dx: Float, dy: Float, block: () -> Unit) {
    canvas.save(); canvas.translate(dx, dy); block(); canvas.restore()
  }

  private inline fun rotated3d(canvas: Canvas, cx: Float, cy: Float, bw: Float, rx: Float, ry: Float, block: () -> Unit) {
    cam.save()
    cam.setLocation(0f, 0f, -max(8f, bw / 36f))
    cam.rotateX(rx); cam.rotateY(ry)
    cam.getMatrix(m)
    cam.restore()
    m.preTranslate(-cx, -cy); m.postTranslate(cx, cy)
    canvas.save(); canvas.concat(m); block(); canvas.restore()
  }

  /** Cheap blur look that works on hardware canvases: soft copies on a ring, converging as radius -> 0. */
  private fun fakeBlur(canvas: Canvas, radius: Float, a: Float, content: (Float) -> Unit) {
    if (radius < 0.75f) { content(a); return }
    val n = 8
    for (i in 0 until n) {
      val ang = i * 2 * PI / n
      canvas.save(); canvas.translate((cos(ang) * radius).toFloat(), (sin(ang) * radius).toFloat())
      content(a * 0.22f); canvas.restore()
    }
    content(a * 0.45f)
  }

  private fun tinted(canvas: Canvas, bounds: RectF, color: Int, dx: Float, a: Float, content: (Float) -> Unit) {
    layerPaint.reset()
    layerPaint.colorFilter = PorterDuffColorFilter(color, PorterDuff.Mode.SRC_IN)
    layerPaint.alpha = (a * 255).roundToInt().coerceIn(0, 255)
    val s = canvas.saveLayer(bounds, layerPaint)
    canvas.translate(dx, 0f)
    content(1f)
    canvas.restoreToCount(s)
  }

  private fun glitch(canvas: Canvas, t: Float, box: RectF, seed: Int, content: (Float) -> Unit) {
    val inten = 1f - smooth(0.55f, 1f, t)
    val rnd = Random(seed * 31 + (t * 26).toInt())
    val bw = box.width(); val bh = box.height()
    if (rnd.nextFloat() < 0.18f * inten) return // dropped frame flicker
    r.set(box.left - bw, box.top - bh, box.right + bw, box.bottom + bh)
    val off = bh * 0.09f * inten
    tinted(canvas, r, Color.rgb(255, 0, 90), -off, 0.75f * inten, content)
    tinted(canvas, r, Color.rgb(0, 230, 255), off, 0.75f * inten, content)
    val n = 7
    val sliceH = bh * 1.3f / n
    val y0 = box.top - bh * 0.15f
    for (i in 0 until n) {
      canvas.save()
      canvas.clipRect(-BIG, y0 + i * sliceH, BIG, y0 + (i + 1) * sliceH + 0.5f)
      canvas.translate((rnd.nextFloat() - 0.5f) * bw * 0.28f * inten, 0f)
      content(1f)
      canvas.restore()
    }
  }

  private fun particles(canvas: Canvas, t: Float, box: RectF, color: Int, seed: Int, content: (Float) -> Unit) {
    val rnd = Random(seed)
    val bw = box.width(); val bh = box.height()
    val fade = 1f - smooth(0.72f, 1f, t)
    p.reset(); p.isAntiAlias = true; p.style = Paint.Style.FILL
    for (i in 0 until 90) {
      val tx = box.left + rnd.nextFloat() * bw
      val ty = box.top + rnd.nextFloat() * bh
      val ang = rnd.nextFloat() * 2 * PI
      val dist = max(bw, bh) * (0.6f + rnd.nextFloat() * 1.2f)
      val delay = rnd.nextFloat() * 0.3f
      val size = bh * 0.012f * (1 + rnd.nextFloat() * 1.5f)
      val lt = ((t - delay) / 0.6f).coerceIn(0f, 1f)
      if (lt <= 0f || fade <= 0f) continue
      val le = easeOut(lt)
      val x = tx + (cos(ang) * dist).toFloat() * (1 - le)
      val y = ty + (sin(ang) * dist).toFloat() * (1 - le)
      p.color = alpha(color, fade * min(1f, lt * 3))
      canvas.drawCircle(x, y, size, p)
    }
    content(smooth(0.5f, 1f, t))
  }

  private val flicker = floatArrayOf(0f, 1f, 0f, 0f, 0.8f, 0f, 1f, 0.3f, 1f, 0f, 1f, 1f, 0.6f, 1f)

  private fun neon(canvas: Canvas, t: Float, box: RectF, color: Int, content: (Float) -> Unit) {
    val f = if (t > 0.62f) 1f else flicker[((t / 0.62f) * (flicker.size - 1)).toInt().coerceIn(0, flicker.size - 1)]
    if (f > 0f) {
      val rad = max(box.width(), box.height()) * 0.75f
      p.reset(); p.isAntiAlias = true
      p.shader = RadialGradient(box.centerX(), box.centerY(), rad, alpha(color, 0.32f * f * (1 - t * 0.6f)), Color.TRANSPARENT, Shader.TileMode.CLAMP)
      canvas.drawCircle(box.centerX(), box.centerY(), rad, p)
      content(f)
    }
  }

  private val mono: Typeface = Typeface.MONOSPACE

  private fun matrix(canvas: Canvas, t: Float, box: RectF, seed: Int, content: (Float) -> Unit) {
    val bw = box.width(); val bh = box.height()
    val reveal = box.top + bh * easeOut(smooth(0.15f, 0.95f, t))
    canvas.save(); canvas.clipRect(-BIG, -BIG, BIG, reveal); content(1f); canvas.restore()
    val fade = 1f - smooth(0.75f, 1f, t)
    if (fade <= 0f) return
    val cs = max(8f, bh * 0.16f)
    val cols = max(3, (bw / (cs * 0.8f)).toInt())
    p.reset(); p.isAntiAlias = true; p.typeface = mono; p.textSize = cs; p.textAlign = Paint.Align.CENTER
    val rnd = Random(seed)
    val tick = (t * 22).toInt()
    for (c in 0 until cols) {
      val x = box.left + (c + 0.5f) * bw / cols
      val head = box.top - bh * 0.4f + (t * 1.7f + rnd.nextFloat() * 0.5f) * bh
      for (k in 0 until 7) {
        val y = head - k * cs
        if (y < box.top - cs || y > box.bottom + cs) continue
        p.color = if (k == 0) Color.argb((255 * fade).toInt(), 220, 255, 230)
        else Color.argb((255 * fade * (1 - k / 7f)).toInt(), 57, 255, 136)
        val ch = ('0' + Random(seed + c * 131 + k * 17 + tick).nextInt(10)).toString()
        canvas.drawText(ch, x, y, p)
      }
    }
  }
}
