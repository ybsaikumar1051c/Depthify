package expo.modules.depthifynative

import android.app.AlarmManager
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.LinearGradient
import android.graphics.Paint
import android.graphics.RectF
import android.graphics.Shader
import android.os.BatteryManager
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Date
import java.util.Locale
import kotlin.math.cos
import kotlin.math.max
import kotlin.math.roundToInt
import kotlin.math.sin

/** The strings a clock shows at a given moment. The app preview gets the same values via clockSnapshot(). */
data class ClockSnapshot(
  val hours: String,
  val minutes: String,
  val seconds: String,
  val h24: Int,
  val minute: Int,
  val second: Int,
  val date: String,
  val info: String
) {
  fun toMap() = mapOf(
    "hours" to hours, "minutes" to minutes, "seconds" to seconds, "h24" to h24, "minute" to minute,
    "second" to second, "date" to date, "info" to info
  )
}

object ClockText {
  private var infoCache = ""
  private var infoKey = ""
  private var infoAt = 0L

  /** Always reads the live system clock and default time zone, so manual time / zone changes show at once. */
  fun snapshot(context: Context, cfg: WallpaperConfig, now: Date = Date()): ClockSnapshot {
    val cal = Calendar.getInstance().apply { time = now }
    val h24 = cal.get(Calendar.HOUR_OF_DAY)
    val minute = cal.get(Calendar.MINUTE)
    // 12-hour mode is always two digits too: 01, 02 … 12
    val h12 = (h24 % 12).takeIf { it != 0 } ?: 12
    val hours = "%02d".format(if (cfg.clock.use24h) h24 else h12)
    val second = cal.get(Calendar.SECOND)
    return ClockSnapshot(
      hours = hours,
      minutes = "%02d".format(minute),
      seconds = "%02d".format(second),
      h24 = h24,
      minute = minute,
      second = second,
      date = if (cfg.date.show) formatDate(cfg.date.format, now) else "",
      info = if (cfg.info.any) info(context, cfg, now) else ""
    )
  }

  fun formatDate(format: String, now: Date): String {
    val loc = Locale.getDefault()
    fun f(p: String) = SimpleDateFormat(p, loc).format(now)
    return when (format) {
      "long" -> f("EEEE, MMMM d")            // Monday, December 9
      "full" -> f("dd MMMM yyyy")            // 09 December 2026
      "compact" -> f("EEE | MMM dd").uppercase(loc) // WED | DEC 09
      "numeric" -> f("EEEE, dd/MM/yyyy")     // Wednesday, 09/12/2026
      "slash" -> f("dd/MM/yyyy")             // 09/12/2026
      "daymonth" -> f("d MMMM")              // 9 December
      "weekday" -> f("EEEE")                 // Wednesday
      "caps" -> f("EEEE, MMMM d").uppercase(loc) // WEDNESDAY, DECEMBER 9
      else -> f("EEE, d MMMM")               // Wed, 9 December
    }
  }

  private fun info(context: Context, cfg: WallpaperConfig, now: Date): String {
    val key = cfg.info.toString() + cfg.clock.use24h
    val t = System.currentTimeMillis()
    // Battery / alarm lookups are cheap but not free; refresh at most every 20 s (and on minute change via key).
    val minuteKey = key + (now.time / 60_000L)
    if (minuteKey == infoKey && t - infoAt < 20_000L) return infoCache
    val parts = mutableListOf<String>()
    val cal = Calendar.getInstance().apply { time = now }
    val hour = cal.get(Calendar.HOUR_OF_DAY)
    if (cfg.info.greeting) {
      parts += when {
        hour < 5 -> "Good night"
        hour < 12 -> "Good morning"
        hour < 17 -> "Good afternoon"
        hour < 21 -> "Good evening"
        else -> "Good night"
      }
    }
    if (cfg.info.battery) {
      val b = context.registerReceiver(null, IntentFilter(Intent.ACTION_BATTERY_CHANGED))
      val level = b?.getIntExtra(BatteryManager.EXTRA_LEVEL, -1) ?: -1
      val scale = b?.getIntExtra(BatteryManager.EXTRA_SCALE, 100) ?: 100
      val status = b?.getIntExtra(BatteryManager.EXTRA_STATUS, -1) ?: -1
      if (level >= 0 && scale > 0) {
        val pct = (level * 100f / scale).roundToInt()
        val charging = status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL
        parts += if (charging) "Charging $pct%" else "Battery $pct%"
      }
    }
    if (cfg.info.alarm) {
      val am = context.getSystemService(AlarmManager::class.java)
      am?.nextAlarmClock?.triggerTime?.let {
        parts += "Alarm " + SimpleDateFormat(if (cfg.clock.use24h) "HH:mm" else "h:mm a", Locale.getDefault()).format(Date(it))
      }
    }
    if (cfg.info.dayProgress) {
      val mins = hour * 60 + cal.get(Calendar.MINUTE)
      parts += "Day ${(mins * 100f / 1440f).roundToInt()}%"
    }
    infoCache = parts.joinToString("  ·  ")
    infoKey = minuteKey
    infoAt = t
    return infoCache
  }
}

/**
 * Clock layout. src/clockLayout.ts implements exactly the same maths so the preview matches the wallpaper.
 * Sizes are fractions of screen width; y positions fractions of screen height.
 */
class ClockLayout(cfg: WallpaperConfig, metrics: (String) -> Pair<Float, Float>, w: Float, h: Float) {
  val c = cfg.clock
  val d = cfg.date
  val s = c.size * w
  val asc: Float
  val desc: Float
  val anchorX = c.x * w
  val top = c.y * h
  var bottom = 0f
  var baseline1 = 0f
  var baseline2 = 0f
  var baseline3 = 0f
  /** flip / analog block */
  var left = 0f
  var blockW = 0f
  val cardW = s * 1.22f
  val cardH = s * 1.18f
  val cardGap = s * 0.10f

  val dateSize = d.size * w
  val dateAsc: Float
  val dateDesc: Float
  val dateX: Float
  val dateBaseline: Float
  val dateAlign: Align

  val infoSize = 0.034f * w
  val infoBaseline: Float

  val pivotY: Float

  init {
    val (a, ds) = metrics(c.fontId)
    asc = a * s
    desc = ds * s
    when (c.kind) {
      ClockKind.DIGITAL -> {
        baseline1 = top + asc
        bottom = baseline1 + desc
      }
      ClockKind.STACKED -> {
        baseline1 = top + asc
        baseline2 = baseline1 + (asc + desc) * c.lineSpacing
        baseline3 = baseline2 + (asc + desc) * c.lineSpacing
        bottom = (if (c.seconds) baseline3 else baseline2) + desc
      }
      ClockKind.FLIP -> {
        val n = if (c.seconds) 3 else 2
        blockW = cardW * n + cardGap * (n - 1)
        bottom = top + cardH
        baseline1 = top + cardH / 2f + (asc - desc) / 2f
      }
      ClockKind.ANALOG -> {
        blockW = s
        bottom = top + s
      }
    }
    left = when (c.align) {
      Align.LEFT -> anchorX
      Align.CENTER -> anchorX - blockW / 2f
      Align.RIGHT -> anchorX - blockW
    }
    pivotY = (top + bottom) / 2f

    val (da, dd) = metrics(d.fontId)
    dateAsc = da * dateSize
    dateDesc = dd * dateSize
    if (d.attached) {
      dateX = anchorX
      dateAlign = c.align
      dateBaseline = if (d.position == "below") bottom + d.gap * w + dateAsc else top - d.gap * w - dateDesc
    } else {
      dateX = d.x * w
      dateAlign = d.align
      dateBaseline = d.y * h + dateAsc
    }

    val (ia, _) = metrics(d.fontId)
    val belowDate = d.show && d.attached && d.position == "below"
    val infoTop = max(bottom, if (belowDate) dateBaseline + dateDesc else bottom) + 0.02f * w
    infoBaseline = infoTop + ia * infoSize
  }
}

/** Draws clock + date + info with all effects. Shared by the live wallpaper and PNG export. */
class ClockRenderer(private val context: Context) {
  private val text = Paint(Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG)
  private val shape = Paint(Paint.ANTI_ALIAS_FLAG)
  private val rect = RectF()
  private val metricsCache = HashMap<String, Pair<Float, Float>>()

  private fun metrics(id: String) = metricsCache.getOrPut(id) { Fonts.metrics(context.assets, id) }

  /** Separator used before the seconds (falls back to a space for "no separator" styles). */
  private fun secSep(c: ClockConfig) = c.separator.ifBlank { " " }

  /** Digital clock text, e.g. 09:41 or 09:41:07. */
  private fun digitalText(snap: ClockSnapshot, c: ClockConfig) =
    snap.hours + c.separator + snap.minutes + (if (c.seconds) secSep(c) + snap.seconds else "")

  private fun textWidth(s: String, fontId: String, size: Float, ls: Float): Float {
    setupText(fontId, size, Align.LEFT, ls)
    return text.measureText(s)
  }

  private fun boxAt(x: Float, width: Float, align: Align, top: Float, bottom: Float, out: RectF) {
    val l = when (align) { Align.LEFT -> x; Align.CENTER -> x - width / 2f; Align.RIGHT -> x - width }
    out.set(l, top, l + width, bottom)
  }

  private val clockBox = RectF()
  private val dateBox = RectF()
  private val infoBox = RectF()

  /**
   * @param alphaMul extra opacity for the whole clock (used for the "in front of subject" overlap pass)
   * @param anim wake-up animation progress; null = plain clock
   */
  fun draw(
    canvas: Canvas, w: Int, h: Int, cfg: WallpaperConfig, now: Date, dx: Float, dy: Float,
    alphaMul: Float = 1f, anim: AnimState? = null
  ) {
    val W = w.toFloat()
    val H = h.toFloat()
    val c = cfg.clock
    val d = cfg.date
    val snap = ClockText.snapshot(context, cfg, now)
    val L = ClockLayout(cfg, ::metrics, W, H)

    // bounding boxes (layout space, before rotation) that the animations work in
    when (c.kind) {
      ClockKind.DIGITAL -> boxAt(L.anchorX, textWidth(digitalText(snap, c), c.fontId, L.s, c.letterSpacing), c.align, L.top, L.bottom, clockBox)
      ClockKind.STACKED -> {
        val wMax = listOf(snap.hours, snap.minutes, if (c.seconds) snap.seconds else "")
          .maxOf { textWidth(it, c.fontId, L.s, c.letterSpacing) }
        boxAt(L.anchorX, wMax, c.align, L.top, L.bottom, clockBox)
      }
      else -> clockBox.set(L.left, L.top, L.left + L.blockW, L.bottom)
    }
    if (d.show && snap.date.isNotEmpty()) {
      boxAt(L.dateX, textWidth(snap.date, d.fontId, L.dateSize, d.letterSpacing), L.dateAlign,
        L.dateBaseline - L.dateAsc, L.dateBaseline + L.dateDesc, dateBox)
    }
    if (snap.info.isNotEmpty()) {
      boxAt(L.anchorX, textWidth(snap.info, d.fontId, L.infoSize, 0.02f), c.align,
        L.infoBaseline - L.infoSize, L.infoBaseline + L.infoSize * 0.3f, infoBox)
    }
    val dateColor = d.color ?: c.color
    // Stretch: a scale around a pivot on the side facing the attached date, so the layout is untouched
    // and the date never gets covered. The animation boxes are stretched the same way.
    val cpx = L.anchorX
    val cpy = clockPivotY(cfg, L)
    val dpx = L.dateX
    val dpy = datePivotY(cfg, L)
    stretchBox(clockBox, c.stretchX, c.stretchY, cpx, cpy)
    if (d.show && snap.date.isNotEmpty()) stretchBox(dateBox, d.stretchX, d.stretchY, dpx, dpy)

    canvas.save()
    canvas.translate(dx, dy)

    // --- clock (+ attached date / info), rotated together ---
    canvas.save()
    canvas.rotate(c.rotation, L.anchorX, L.pivotY)
    AnimFx.draw(canvas, anim?.clockType ?: "none", anim?.clockT ?: 1f, clockBox, c.color, anim?.seed ?: 0) { a ->
      withAlpha(canvas, c.opacity * alphaMul * a) {
        canvas.save()
        canvas.scale(c.stretchX, c.stretchY, cpx, cpy)
        drawClockBody(canvas, snap, c, L)
        canvas.restore()
      }
    }
    if (d.show && d.attached && snap.date.isNotEmpty()) {
      AnimFx.draw(canvas, anim?.dateType ?: "none", anim?.dateT ?: 1f, dateBox, dateColor, (anim?.seed ?: 0) + 1) { a ->
        drawDate(canvas, snap.date, cfg, L, alphaMul * a)
      }
    }
    if (cfg.info.any && snap.info.isNotEmpty()) {
      AnimFx.draw(canvas, anim?.dateType ?: "none", anim?.dateT ?: 1f, infoBox, dateColor, (anim?.seed ?: 0) + 2) { a ->
        withAlpha(canvas, d.opacity * c.opacity.coerceAtLeast(0.6f) * alphaMul * a) {
          styled(canvas, snap.info, L.anchorX, L.infoBaseline, d.fontId, L.infoSize, c.align, 0.02f,
            dateColor, c.color2, "solid", false, c.shadow, 0f, 0f, 0f)
        }
      }
    }
    canvas.restore()

    // --- free date (not rotated with the clock) ---
    if (d.show && !d.attached && snap.date.isNotEmpty()) {
      AnimFx.draw(canvas, anim?.dateType ?: "none", anim?.dateT ?: 1f, dateBox, dateColor, (anim?.seed ?: 0) + 1) { a ->
        drawDate(canvas, snap.date, cfg, L, alphaMul * a)
      }
    }

    canvas.restore()
  }

  private fun drawClockBody(canvas: Canvas, snap: ClockSnapshot, c: ClockConfig, L: ClockLayout) {
    when (c.kind) {
      ClockKind.DIGITAL -> {
        if (c.fill == "duo") {
          duoLine(canvas, snap.hours + c.separator, snap.minutes + (if (c.seconds) secSep(c) + snap.seconds else ""), L.anchorX, L.baseline1, c, L)
        } else {
          styled(canvas, digitalText(snap, c), L.anchorX, L.baseline1, c.fontId, L.s, c.align,
            c.letterSpacing, c.color, c.color2, c.fill, c.outline, c.shadow, c.glow, L.asc, L.desc)
        }
      }
      ClockKind.STACKED -> {
        val fill = if (c.fill == "duo") "solid" else c.fill
        styled(canvas, snap.hours, L.anchorX, L.baseline1, c.fontId, L.s, c.align, c.letterSpacing,
          c.color, c.color2, fill, c.outline, c.shadow, c.glow, L.asc, L.desc)
        val m2 = if (c.fill == "duo") c.color2 else c.color
        styled(canvas, snap.minutes, L.anchorX, L.baseline2, c.fontId, L.s, c.align, c.letterSpacing,
          m2, c.color2, fill, c.outline, c.shadow, c.glow, L.asc, L.desc)
        if (c.seconds) {
          styled(canvas, snap.seconds, L.anchorX, L.baseline3, c.fontId, L.s, c.align, c.letterSpacing,
            m2, c.color2, fill, c.outline, c.shadow, c.glow, L.asc, L.desc)
        }
      }
      ClockKind.FLIP -> drawFlip(canvas, snap, c, L)
      ClockKind.ANALOG -> drawAnalog(canvas, snap, c, L)
    }
  }

  private fun drawDate(canvas: Canvas, date: String, cfg: WallpaperConfig, L: ClockLayout, alphaMul: Float) {
    val d = cfg.date
    withAlpha(canvas, d.opacity * alphaMul) {
      canvas.save()
      canvas.scale(d.stretchX, d.stretchY, L.dateX, datePivotY(cfg, L))
      styled(canvas, date, L.dateX, L.dateBaseline, d.fontId, L.dateSize, L.dateAlign, d.letterSpacing,
        d.color ?: cfg.clock.color, cfg.clock.color2, "solid", false, cfg.clock.shadow, 0f, L.dateAsc, L.dateDesc)
      canvas.restore()
    }
  }

  /** Mirror: clockPivotY() / datePivotY() in src/clockLayout.ts */
  private fun clockPivotY(cfg: WallpaperConfig, L: ClockLayout): Float {
    val d = cfg.date
    return if (d.show && d.attached) (if (d.position == "below") L.bottom else L.top) else (L.top + L.bottom) / 2f
  }

  private fun datePivotY(cfg: WallpaperConfig, L: ClockLayout): Float {
    val d = cfg.date
    val top = L.dateBaseline - L.dateAsc
    val bottom = L.dateBaseline + L.dateDesc
    return if (d.attached) (if (d.position == "below") top else bottom) else (top + bottom) / 2f
  }

  private fun stretchBox(b: RectF, sx: Float, sy: Float, px: Float, py: Float) {
    if (sx == 1f && sy == 1f) return
    b.set(px + (b.left - px) * sx, py + (b.top - py) * sy, px + (b.right - px) * sx, py + (b.bottom - py) * sy)
  }

  private inline fun withAlpha(canvas: Canvas, alpha: Float, block: () -> Unit) {
    val a = alpha.coerceIn(0f, 1f)
    if (a <= 0.003f) return
    if (a >= 0.997f) { block(); return }
    val save = canvas.saveLayerAlpha(null, (a * 255).roundToInt())
    block()
    canvas.restoreToCount(save)
  }

  private fun alpha(color: Int, a: Float) = Color.argb((Color.alpha(color) * a).roundToInt().coerceIn(0, 255), Color.red(color), Color.green(color), Color.blue(color))

  private fun paintAlign(a: Align) = when (a) {
    Align.LEFT -> Paint.Align.LEFT
    Align.CENTER -> Paint.Align.CENTER
    Align.RIGHT -> Paint.Align.RIGHT
  }

  private fun setupText(fontId: String, size: Float, align: Align, ls: Float) {
    text.reset()
    text.flags = Paint.ANTI_ALIAS_FLAG or Paint.SUBPIXEL_TEXT_FLAG
    text.typeface = Fonts.typeface(context.assets, fontId)
    text.textSize = size
    text.textAlign = paintAlign(align)
    text.letterSpacing = ls
  }

  private fun applyShadow(p: Paint, shadow: String, size: Float) {
    when (shadow) {
      "soft" -> p.setShadowLayer(size * 0.06f, 0f, size * 0.02f, Color.argb(130, 0, 0, 0))
      "strong" -> p.setShadowLayer(size * 0.025f, 0f, size * 0.035f, Color.argb(220, 0, 0, 0))
      else -> p.clearShadowLayer()
    }
  }

  /** Text with glow, shadow and solid / gradient / glass fill (or outline). */
  private fun styled(
    canvas: Canvas, s: String, x: Float, baseline: Float, fontId: String, size: Float, align: Align, ls: Float,
    color: Int, color2: Int, fill: String, outline: Boolean, shadow: String, glow: Float, asc: Float, desc: Float
  ) {
    if (s.isEmpty()) return
    setupText(fontId, size, align, ls)
    val a = if (asc > 0f) asc else size * 0.93f
    val de = if (desc > 0f) desc else size * 0.24f

    if (glow > 0.01f) {
      // Only a halo, scaled by the glow amount; it keeps the text's own style (an outline stays an outline)
      // so a low glow never paints a solid copy of the clock over the chosen look.
      text.style = if (outline) Paint.Style.STROKE else Paint.Style.FILL
      text.strokeWidth = size * 0.022f
      text.color = alpha(color, 0.25f * glow)
      text.setShadowLayer(size * 0.18f * glow, 0f, 0f, alpha(color, (0.3f + 0.7f * glow).coerceAtMost(1f)))
      canvas.drawText(s, x, baseline, text)
      text.clearShadowLayer()
    }

    // Drop shadow: offset dark copies (mirror of ClockLayer.tsx), so soft / strong look exactly like the
    // editor and also work with outline, gradient and glass text (a paint shadow layer barely showed there).
    if (shadow == "soft" || shadow == "strong") {
      val strong = shadow == "strong"
      val sdy = size * (if (strong) 0.035f else 0.02f)
      val spread = size * (if (strong) 0.012f else 0.03f)
      val op = if (strong) 0.45f else 0.16f
      text.shader = null
      text.clearShadowLayer()
      text.style = if (outline) Paint.Style.STROKE else Paint.Style.FILL
      text.strokeWidth = size * 0.022f
      text.color = Color.argb((op * 255).roundToInt(), 0, 0, 0)
      canvas.drawText(s, x - spread, baseline + sdy, text)
      canvas.drawText(s, x, baseline + sdy, text)
      canvas.drawText(s, x + spread, baseline + sdy, text)
    }
    text.clearShadowLayer()
    if (outline) {
      text.style = Paint.Style.STROKE
      text.strokeWidth = size * 0.022f
    } else {
      text.style = Paint.Style.FILL
    }
    when (fill) {
      "gradient" -> {
        text.color = Color.WHITE
        text.shader = LinearGradient(0f, baseline - a, 0f, baseline + de, color, color2, Shader.TileMode.CLAMP)
      }
      "glass" -> {
        text.color = Color.WHITE
        text.shader = LinearGradient(0f, baseline - a, 0f, baseline + de, alpha(color, 0.92f), alpha(color, 0.38f), Shader.TileMode.CLAMP)
      }
      else -> {
        text.shader = null
        text.color = color
      }
    }
    canvas.drawText(s, x, baseline, text)
    text.shader = null
    text.clearShadowLayer()

    if (fill == "glass" && !outline) {
      text.style = Paint.Style.STROKE
      text.strokeWidth = size * 0.012f
      text.color = alpha(Color.WHITE, 0.55f)
      canvas.drawText(s, x, baseline, text)
    }
  }

  /** Two-tone single line: hours (+ separator) in colour 1, minutes in colour 2. */
  private fun duoLine(canvas: Canvas, part1: String, part2: String, x: Float, baseline: Float, c: ClockConfig, L: ClockLayout) {
    setupText(c.fontId, L.s, Align.LEFT, c.letterSpacing)
    val w1 = text.measureText(part1)
    val total = text.measureText(part1 + part2)
    val start = when (c.align) {
      Align.LEFT -> x
      Align.CENTER -> x - total / 2f
      Align.RIGHT -> x - total
    }
    styled(canvas, part1, start, baseline, c.fontId, L.s, Align.LEFT, c.letterSpacing, c.color, c.color2, "solid", c.outline, c.shadow, c.glow, L.asc, L.desc)
    styled(canvas, part2, start + w1, baseline, c.fontId, L.s, Align.LEFT, c.letterSpacing, c.color2, c.color2, "solid", c.outline, c.shadow, c.glow, L.asc, L.desc)
  }

  private fun drawFlip(canvas: Canvas, snap: ClockSnapshot, c: ClockConfig, L: ClockLayout) {
    val digits = if (c.seconds) listOf(snap.hours, snap.minutes, snap.seconds) else listOf(snap.hours, snap.minutes)
    for (i in digits.indices) {
      val x0 = L.left + i * (L.cardW + L.cardGap)
      rect.set(x0, L.top, x0 + L.cardW, L.top + L.cardH)
      shape.reset()
      shape.isAntiAlias = true
      shape.style = Paint.Style.FILL
      shape.color = Color.argb(235, 22, 22, 24)
      applyShadow(shape, c.shadow, L.s)
      val r = L.cardW * 0.12f
      canvas.drawRoundRect(rect, r, r, shape)
      shape.clearShadowLayer()
      val col = if (c.fill == "duo" && i >= 1) c.color2 else c.color
      styled(canvas, digits[i], x0 + L.cardW / 2f, L.baseline1, c.fontId, L.s, Align.CENTER, c.letterSpacing,
        col, c.color2, if (c.fill == "duo") "solid" else c.fill, c.outline, "none", c.glow, L.asc, L.desc)
      // the hinge line across the middle of the card
      shape.color = Color.argb(170, 0, 0, 0)
      shape.strokeWidth = max(1f, L.s * 0.025f)
      val mid = L.top + L.cardH / 2f
      canvas.drawLine(x0, mid, x0 + L.cardW, mid, shape)
    }
  }

  private fun drawAnalog(canvas: Canvas, snap: ClockSnapshot, c: ClockConfig, L: ClockLayout) {
    val D = L.s
    val R = D / 2f
    val cx = L.left + R
    val cy = L.top + R
    shape.reset()
    shape.isAntiAlias = true
    // glass face
    shape.style = Paint.Style.FILL
    shape.color = alpha(c.color, 0.10f)
    applyShadow(shape, c.shadow, D * 0.3f)
    canvas.drawCircle(cx, cy, R, shape)
    shape.clearShadowLayer()
    shape.style = Paint.Style.STROKE
    shape.strokeWidth = D * 0.006f
    shape.color = alpha(c.color, 0.35f)
    canvas.drawCircle(cx, cy, R, shape)
    // ticks
    shape.strokeCap = Paint.Cap.ROUND
    shape.strokeWidth = D * 0.014f
    shape.color = alpha(c.color, 0.55f)
    for (i in 0 until 12) {
      if (i % 3 == 0) continue
      val a = Math.toRadians(i * 30.0)
      canvas.drawLine(
        cx + (sin(a) * R * 0.80).toFloat(), cy - (cos(a) * R * 0.80).toFloat(),
        cx + (sin(a) * R * 0.90).toFloat(), cy - (cos(a) * R * 0.90).toFloat(), shape
      )
    }
    // numerals 12 / 3 / 6 / 9
    val ns = D * 0.14f
    val (na, nd) = metrics(c.fontId)
    listOf("12" to 0.0, "3" to 90.0, "6" to 180.0, "9" to 270.0).forEach { (label, deg) ->
      val a = Math.toRadians(deg)
      val px = cx + (sin(a) * R * 0.70).toFloat()
      val py = cy - (cos(a) * R * 0.70).toFloat() + (na - nd) * ns / 2f
      styled(canvas, label, px, py, c.fontId, ns, Align.CENTER, 0f, alpha(c.color, 0.85f), c.color2, "solid", false, "none", 0f, na * ns, nd * ns)
    }
    // hands
    fun hand(deg: Double, len: Float, width: Float, color: Int) {
      val a = Math.toRadians(deg)
      shape.style = Paint.Style.STROKE
      shape.strokeCap = Paint.Cap.ROUND
      shape.strokeWidth = width
      shape.color = color
      if (c.glow > 0f) shape.setShadowLayer(D * 0.05f * c.glow, 0f, 0f, c.color) else applyShadow(shape, c.shadow, D * 0.3f)
      canvas.drawLine(cx, cy, cx + (sin(a) * len).toFloat(), cy - (cos(a) * len).toFloat(), shape)
      shape.clearShadowLayer()
    }
    hand(((snap.h24 % 12) + snap.minute / 60.0) * 30.0, R * 0.50f, D * 0.035f, c.color)
    hand((snap.minute + snap.second / 60.0) * 6.0, R * 0.74f, D * 0.022f, alpha(c.color, 0.9f))
    if (c.seconds) hand(snap.second * 6.0, R * 0.82f, D * 0.008f, c.color2)
    shape.style = Paint.Style.FILL
    shape.color = c.color
    canvas.drawCircle(cx, cy, D * 0.022f, shape)
  }
}
