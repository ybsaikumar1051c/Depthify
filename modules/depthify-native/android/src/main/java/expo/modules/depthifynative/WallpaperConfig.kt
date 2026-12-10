package expo.modules.depthifynative

import android.graphics.Color
import org.json.JSONObject

/*
 * Wallpaper configuration, parsed from the JSON the app writes (see src/config.ts for the TypeScript mirror).
 * A "clock style" is just a preset of these fields, so the renderer only ever reads this model,
 * which is also what makes fully custom clocks possible.
 */

enum class ClockKind { DIGITAL, STACKED, FLIP, ANALOG }
enum class Align { LEFT, CENTER, RIGHT }

data class ClockConfig(
  val kind: ClockKind = ClockKind.DIGITAL,
  val fontId: String = "thin",
  /** Font size (or analog diameter) as a fraction of screen width. */
  val size: Float = 0.30f,
  val color: Int = Color.WHITE,
  val color2: Int = Color.WHITE,
  /** solid | gradient | glass */
  val fill: String = "solid",
  val outline: Boolean = false,
  val letterSpacing: Float = -0.02f,
  val lineSpacing: Float = 0.8f,
  val separator: String = ":",
  /** Anchor point (left edge / centre / right edge depending on [align]), fractions of width / height. */
  val x: Float = 0.5f,
  val y: Float = 0.16f,
  val align: Align = Align.CENTER,
  val rotation: Float = 0f,
  val opacity: Float = 1f,
  /** none | soft | strong */
  val shadow: String = "none",
  val glow: Float = 0f,
  /** 1 = subject fully covers the clock, 0 = clock fully in front of the subject. */
  val overlap: Float = 1f,
  val use24h: Boolean = true,
  val seconds: Boolean = false,
  /** Stretch (1 = normal), 0.5..2: wider / taller without changing the layout. */
  val stretchX: Float = 1f,
  val stretchY: Float = 1f
)

data class DateConfig(
  val show: Boolean = true,
  /** short | long | full | compact | numeric | daymonth | weekday */
  val format: String = "short",
  val fontId: String = "medium",
  val size: Float = 0.045f,
  /** null = same colour as the clock */
  val color: Int? = null,
  val letterSpacing: Float = 0f,
  val opacity: Float = 1f,
  /** attached: positioned relative to the clock. Otherwise free at (x, y). */
  val attached: Boolean = true,
  /** above | below (attached only) */
  val position: String = "above",
  val gap: Float = 0.01f,
  val x: Float = 0.5f,
  val y: Float = 0.10f,
  val align: Align = Align.CENTER,
  val stretchX: Float = 1f,
  val stretchY: Float = 1f
)

data class InfoConfig(
  val battery: Boolean = false,
  val alarm: Boolean = false,
  val dayProgress: Boolean = false,
  val greeting: Boolean = false
) {
  val any: Boolean get() = battery || alarm || dayProgress || greeting
}

/** Wake-up animation, played when the screen turns on (power button) and the wallpaper becomes visible. */
data class AnimConfig(
  val enabled: Boolean = true,
  /** an id from AnimIds.ALL */
  val clock: String = "fade",
  val date: String = "slideUp",
  val duration: Long = 900L,
  /** the date starts this much later than the clock */
  val dateDelay: Long = 150L,
  /** pick a new random animation on every wake */
  val random: Boolean = false
)

/** Phase 3 depth effects. */
data class DepthFx(
  /** background blur 0..1 (the middle layer gets half), subject stays sharp: portrait look */
  val blur: Float = 0f,
  /** soft shadow of the subject falling on the clock 0..1 */
  val shadow: Float = 0f,
  /** 3D dolly-zoom when the screen wakes 0..1 */
  val zoom: Float = 0.5f
)

data class WallpaperConfig(
  val clock: ClockConfig = ClockConfig(),
  val date: DateConfig = DateConfig(),
  val info: InfoConfig = InfoConfig(),
  val anim: AnimConfig = AnimConfig(),
  val parallax: Boolean = true,
  val parallaxStrength: Float = 1f,
  /** drag on the home screen / home-page swipes move the layers too */
  val touchParallax: Boolean = true,
  val depth: DepthFx = DepthFx(),
  val dim: Float = 0f,
  /** Photo framing: zoom (1 = fill the screen) and offset as fractions of the screen. */
  val imageScale: Float = 1f,
  val imageX: Float = 0f,
  val imageY: Float = 0f
) {
  companion object {
    private fun color(s: String?, fallback: Int): Int =
      if (s.isNullOrBlank()) fallback else runCatching { Color.parseColor(s) }.getOrDefault(fallback)

    private fun align(s: String?) = when (s) {
      "left" -> Align.LEFT
      "right" -> Align.RIGHT
      else -> Align.CENTER
    }

    private fun JSONObject.f(key: String, def: Float, lo: Float, hi: Float) =
      optDouble(key, def.toDouble()).toFloat().let { if (it.isNaN()) def else it.coerceIn(lo, hi) }

    fun fromJson(json: String?): WallpaperConfig {
      if (json.isNullOrBlank()) return WallpaperConfig()
      val o = JSONObject(json)
      val c = o.optJSONObject("clock") ?: JSONObject()
      val d = o.optJSONObject("date") ?: JSONObject()
      val i = o.optJSONObject("info") ?: JSONObject()
      val p = o.optJSONObject("parallax") ?: JSONObject()
      val an = o.optJSONObject("anim") ?: JSONObject()
      val clockColor = color(c.optString("color"), Color.WHITE)
      return WallpaperConfig(
        clock = ClockConfig(
          kind = when (c.optString("kind")) {
            "stacked" -> ClockKind.STACKED
            "flip" -> ClockKind.FLIP
            "analog" -> ClockKind.ANALOG
            else -> ClockKind.DIGITAL
          },
          fontId = c.optString("fontId", "thin"),
          size = c.f("size", 0.30f, 0.05f, 1.2f),
          color = clockColor,
          color2 = color(c.optString("color2"), clockColor),
          fill = c.optString("fill", "solid"),
          outline = c.optBoolean("outline", false),
          letterSpacing = c.f("letterSpacing", -0.02f, -0.2f, 0.6f),
          lineSpacing = c.f("lineSpacing", 0.8f, 0.4f, 2f),
          separator = c.optString("separator", ":"),
          x = c.f("x", 0.5f, -0.5f, 1.5f),
          y = c.f("y", 0.16f, -0.2f, 1.1f),
          align = align(c.optString("align")),
          rotation = c.f("rotation", 0f, -180f, 180f),
          opacity = c.f("opacity", 1f, 0f, 1f),
          shadow = c.optString("shadow", "none"),
          glow = c.f("glow", 0f, 0f, 1f),
          overlap = c.f("overlap", 1f, 0f, 1f),
          use24h = c.optBoolean("use24h", true),
          seconds = c.optBoolean("seconds", false),
          stretchX = c.f("stretchX", 1f, 0.5f, 3f),
          stretchY = c.f("stretchY", 1f, 0.5f, 3f)
        ),
        date = DateConfig(
          show = d.optBoolean("show", true),
          format = d.optString("format", "short"),
          fontId = d.optString("fontId", "medium"),
          size = d.f("size", 0.045f, 0.015f, 0.25f),
          color = if (d.optString("color").isNullOrBlank()) null else color(d.optString("color"), clockColor),
          letterSpacing = d.f("letterSpacing", 0f, -0.2f, 0.8f),
          opacity = d.f("opacity", 1f, 0f, 1f),
          attached = d.optBoolean("attached", true),
          position = d.optString("position", "above"),
          gap = d.f("gap", 0.01f, -0.2f, 0.4f),
          x = d.f("x", 0.5f, -0.5f, 1.5f),
          y = d.f("y", 0.10f, -0.2f, 1.1f),
          align = align(d.optString("align")),
          stretchX = d.f("stretchX", 1f, 0.5f, 3f),
          stretchY = d.f("stretchY", 1f, 0.5f, 3f)
        ),
        info = InfoConfig(
          battery = i.optBoolean("battery", false),
          alarm = i.optBoolean("alarm", false),
          dayProgress = i.optBoolean("dayProgress", false),
          greeting = i.optBoolean("greeting", false)
        ),
        anim = AnimConfig(
          enabled = an.optBoolean("enabled", true),
          clock = an.optString("clock", "fade"),
          date = an.optString("date", "slideUp"),
          duration = an.optLong("duration", 900L).coerceIn(200L, 4000L),
          dateDelay = an.optLong("dateDelay", 150L).coerceIn(0L, 2000L),
          random = an.optBoolean("random", false)
        ),
        parallax = p.optBoolean("enabled", true),
        parallaxStrength = p.f("strength", 1f, 0f, 2f),
        touchParallax = p.optBoolean("touch", true),
        depth = (o.optJSONObject("depth") ?: JSONObject()).let { dp ->
          DepthFx(
            blur = dp.f("blur", 0f, 0f, 1f),
            shadow = dp.f("shadow", 0f, 0f, 1f),
            zoom = dp.f("zoom", 0.5f, 0f, 1f)
          )
        },
        dim = o.f("dim", 0f, 0f, 0.8f),
        imageScale = (o.optJSONObject("image") ?: JSONObject()).f("scale", 1f, 0.4f, 5f),
        imageX = (o.optJSONObject("image") ?: JSONObject()).f("x", 0f, -2f, 2f),
        imageY = (o.optJSONObject("image") ?: JSONObject()).f("y", 0f, -2f, 2f)
      )
    }
  }
}
