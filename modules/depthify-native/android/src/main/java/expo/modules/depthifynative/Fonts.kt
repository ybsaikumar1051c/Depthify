package expo.modules.depthifynative

import android.content.res.AssetManager
import android.graphics.Paint
import android.graphics.Typeface

/**
 * Fonts available to clocks and dates. Keep ids in sync with src/fonts.ts.
 * Asset fonts live in this module's assets/fonts/ (SIL Open Font License), where React Native also finds them
 * by file name, so the in-app preview and the wallpaper use the very same font files.
 */
data class FontSpec(val id: String, val family: String, val asset: Boolean = false, val bold: Boolean = false)

object Fonts {
  val all: Map<String, FontSpec> = listOf(
    FontSpec("thin", "sans-serif-thin"),
    FontSpec("light", "sans-serif-light"),
    FontSpec("regular", "sans-serif"),
    FontSpec("medium", "sans-serif-medium"),
    FontSpec("black", "sans-serif-black"),
    FontSpec("condensed", "sans-serif-condensed", bold = true),
    FontSpec("serif", "serif"),
    FontSpec("mono", "monospace", bold = true),
    FontSpec("anton", "Anton-Regular", asset = true),
    FontSpec("bebas", "BebasNeue-Regular", asset = true),
    FontSpec("abril", "AbrilFatface-Regular", asset = true),
    FontSpec("dot", "DotGothic16-Regular", asset = true),
    FontSpec("rounded", "VarelaRound-Regular", asset = true),
    FontSpec("neon", "Monoton-Regular", asset = true),
    FontSpec("pixel", "Silkscreen-Regular", asset = true),
    FontSpec("script", "Pacifico-Regular", asset = true)
  ).associateBy { it.id }

  private val cache = HashMap<String, Typeface>()

  fun typeface(assets: AssetManager, id: String): Typeface = synchronized(cache) {
    cache.getOrPut(id) {
      val f = all[id] ?: all.getValue("regular")
      if (f.asset) {
        runCatching { Typeface.createFromAsset(assets, "fonts/${f.family}.ttf") }.getOrDefault(Typeface.DEFAULT)
      } else {
        Typeface.create(f.family, if (f.bold) Typeface.BOLD else Typeface.NORMAL)
      }
    }
  }

  /** Ascent/descent per 1px of font size, so JS can lay text out exactly like the Canvas renderer. */
  fun metrics(assets: AssetManager, id: String): Pair<Float, Float> {
    val p = Paint().apply { typeface = typeface(assets, id); textSize = 100f }
    val fm = p.fontMetrics
    return Pair(-fm.ascent / 100f, fm.descent / 100f)
  }
}
