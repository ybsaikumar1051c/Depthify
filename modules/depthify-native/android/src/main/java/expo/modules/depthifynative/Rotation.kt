package expo.modules.depthifynative

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/**
 * Auto-change wallpaper: cycles through saved projects. The app writes the list + interval
 * (LiveStore/rotation.json); the live wallpaper advances it while the screen is off, by copying the next
 * project's layers and config into LiveStore, which the engine then reloads.
 *
 * rotation.json: { "projects": [dir…], "interval": minutes (0 = every time the screen locks), "index": n, "last": ms }
 */
object Rotation {
  fun file(ctx: Context) = File(LiveStore.dir(ctx), "rotation.json")

  @Synchronized
  fun maybeAdvance(ctx: Context): Boolean {
    val f = file(ctx)
    if (!f.exists()) return false
    val o = runCatching { JSONObject(f.readText()) }.getOrNull() ?: return false
    val list = o.optJSONArray("projects") ?: JSONArray()
    if (list.length() < 2) return false
    val now = System.currentTimeMillis()
    val last = o.optLong("last", 0L)
    val interval = o.optLong("interval", 60L).coerceAtLeast(0L) * 60_000L
    // Lock and home screens may run two engines that both see SCREEN_OFF: never switch twice in a row.
    if (now - last < maxOf(interval, 5_000L)) return false

    val root = File(ctx.filesDir, "depthify/projects").canonicalFile
    var index = o.optInt("index", -1)
    repeat(list.length()) {
      index = (index + 1) % list.length()
      val dir = File(list.optString(index)).canonicalFile
      if (dir.parentFile == root && apply(ctx, dir)) {
        o.put("index", index).put("last", now)
        f.writeText(o.toString())
        return true
      }
    }
    return false
  }

  /** Copy one saved project (state.json written by the editor) into the live wallpaper's store. */
  private fun apply(ctx: Context, dir: File): Boolean = runCatching {
    val st = JSONObject(File(dir, "state.json").readText())
    val result = st.getJSONObject("result")
    val source = File(ImageIO.toPath(result.getString("source")))
    if (!source.exists()) return false
    source.copyTo(LiveStore.background(ctx), overwrite = true)
    copyOrDelete(result.optString("mid"), LiveStore.mid(ctx))
    copyOrDelete(st.optString("foreground", result.optString("foreground")), LiveStore.subject(ctx))
    LiveStore.config(ctx).writeText((st.optJSONObject("config") ?: JSONObject()).toString())
    LiveStore.markSource(ctx, result.getString("source"), st.optString("foreground", result.optString("foreground")))
    true
  }.getOrDefault(false)

  private fun copyOrDelete(src: String?, dest: File) {
    val f = if (src.isNullOrBlank()) null else File(ImageIO.toPath(src))
    if (f != null && f.exists()) f.copyTo(dest, overwrite = true) else dest.delete()
  }
}
