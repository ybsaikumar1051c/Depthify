package expo.modules.depthifynative

import android.graphics.Color
import org.json.JSONObject

/**
 * Clock styles. Keep in sync with src/clockStyles.ts (same ids, families and sizes)
 * so the in-app preview matches the wallpaper pixel-for-pixel as closely as possible.
 */
data class ClockStyle(
  val id: String,
  val family: String,
  val bold: Boolean,
  /** Font size as a fraction of screen width (before user scale). */
  val size: Float,
  val stacked: Boolean = false,
  val outline: Boolean = false,
  val letterSpacing: Float = 0f
)

object ClockStyles {
  val all = listOf(
    ClockStyle("classic", "sans-serif-thin", bold = false, size = 0.30f, letterSpacing = -0.02f),
    ClockStyle("bold", "sans-serif-black", bold = false, size = 0.28f, letterSpacing = -0.04f),
    ClockStyle("stacked", "sans-serif-condensed", bold = true, size = 0.40f, stacked = true, letterSpacing = -0.03f),
    ClockStyle("serif", "serif", bold = false, size = 0.27f),
    ClockStyle("mono", "monospace", bold = true, size = 0.22f),
    ClockStyle("outline", "sans-serif-black", bold = false, size = 0.30f, outline = true, letterSpacing = -0.02f)
  ).associateBy { it.id }

  fun get(id: String?): ClockStyle = all[id] ?: all.getValue("classic")
}

data class WallpaperConfig(
  val styleId: String = "classic",
  val color: Int = Color.WHITE,
  val scale: Float = 1f,
  /** Vertical position of the clock's top edge, fraction of screen height. */
  val y: Float = 0.16f,
  val showDate: Boolean = true,
  val use24h: Boolean = true,
  val parallax: Boolean = true,
  val parallaxStrength: Float = 1f,
  val dim: Float = 0f
) {
  val style: ClockStyle get() = ClockStyles.get(styleId)

  companion object {
    fun fromJson(json: String?): WallpaperConfig {
      if (json.isNullOrBlank()) return WallpaperConfig()
      val o = JSONObject(json)
      val clock = o.optJSONObject("clock") ?: JSONObject()
      val parallax = o.optJSONObject("parallax") ?: JSONObject()
      return WallpaperConfig(
        styleId = clock.optString("styleId", "classic"),
        color = runCatching { Color.parseColor(clock.optString("color", "#FFFFFF")) }.getOrDefault(Color.WHITE),
        scale = clock.optDouble("scale", 1.0).toFloat().coerceIn(0.4f, 2f),
        y = clock.optDouble("y", 0.16).toFloat().coerceIn(0f, 0.85f),
        showDate = clock.optBoolean("showDate", true),
        use24h = clock.optBoolean("use24h", true),
        parallax = parallax.optBoolean("enabled", true),
        parallaxStrength = parallax.optDouble("strength", 1.0).toFloat().coerceIn(0f, 2f),
        dim = o.optDouble("dim", 0.0).toFloat().coerceIn(0f, 0.8f)
      )
    }
  }
}
