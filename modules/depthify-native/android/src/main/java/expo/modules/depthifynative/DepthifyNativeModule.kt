package expo.modules.depthifynative

import android.app.Activity
import android.app.WallpaperManager
import android.content.ComponentName
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.graphics.Bitmap
import android.graphics.Canvas
import android.os.Build
import android.os.Environment
import android.provider.MediaStore
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject
import java.io.File
import java.util.Date

/**
 * JS API (see modules/depthify-native/index.ts):
 *   getModelStatus, processImage, applyMaskStrokes, rebuildForeground,
 *   renderWallpaper, saveToGallery, setStaticWallpaper, applyLiveWallpaper, isLiveWallpaperActive,
 *   startTilt / stopTilt  (+ "onTilt" events)
 */
class DepthifyNativeModule : Module() {

  private val context: Context
    get() = appContext.reactContext?.applicationContext ?: throw Exceptions.ReactContextLost()

  private val pipeline by lazy { DepthPipeline(context) }
  private var pendingPick: Promise? = null
  private var tilt: TiltSensor? = null
  private var lastTiltEmit = 0L

  override fun definition() = ModuleDefinition {
    Name("DepthifyNative")

    Events("onTilt")

    // Native preview that renders exactly like the wallpaper (used for the wake-animation preview).
    View(DepthPreviewView::class) {
      Prop("layersJson") { view: DepthPreviewView, json: String -> view.setLayers(json) }
      Prop("configJson") { view: DepthPreviewView, json: String -> view.setConfig(json) }
      Prop("playToken") { view: DepthPreviewView, token: Int -> view.setPlayToken(token) }
    }

    Function("getModelStatus") { pipeline.modelStatus() }

    // ---- Clock text & fonts (so the preview matches the wallpaper exactly) ----
    /** fontId -> { ascent, descent } per 1px of font size, measured with the real typefaces. */
    Function("getFontMetrics") {
      Fonts.all.keys.associateWith { id ->
        val (a, d) = Fonts.metrics(context.assets, id)
        mapOf("ascent" to a, "descent" to d)
      }
    }

    /** Width in px of [text] drawn exactly like the renderer does (font, size, letter spacing in em). */
    Function("measureText") { fontId: String, size: Double, letterSpacing: Double, text: String ->
      android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG or android.graphics.Paint.SUBPIXEL_TEXT_FLAG).run {
        typeface = Fonts.typeface(context.assets, fontId)
        textSize = size.toFloat()
        this.letterSpacing = letterSpacing.toFloat()
        measureText(text).toDouble()
      }
    }

    /** Live system time/date/info strings for a config: what the wallpaper would draw right now. */
    Function("clockSnapshot") { configJson: String ->
      ClockText.snapshot(context, WallpaperConfig.fromJson(configJson)).toMap()
    }

    // ---- Saved wallpapers (one folder per project) & presets ----
    Function("listProjects") {
      val root = File(context.filesDir, "depthify/projects")
      (root.listFiles() ?: emptyArray())
        .filter { it.isDirectory && File(it, "state.json").exists() && File(it, "source.jpg").exists() }
        .sortedByDescending { File(it, "state.json").lastModified() }
        .map {
          mapOf(
            "projectDir" to it.absolutePath,
            "source" to File(it, "source.jpg").absolutePath,
            "modified" to File(it, "state.json").lastModified().toDouble()
          )
        }
    }

    Function("loadProjectState") { projectDir: String ->
      val f = File(safeProjectDir(projectDir), "state.json")
      if (f.exists()) f.readText() else null
    }

    AsyncFunction("saveProjectState") { projectDir: String, json: String ->
      val dir = safeProjectDir(projectDir)
      val tmp = File(dir, "state.json.tmp")
      tmp.writeText(json)
      tmp.renameTo(File(dir, "state.json"))
      true
    }

    AsyncFunction("deleteProject") { projectDir: String ->
      safeProjectDir(projectDir).deleteRecursively()
    }

    /** Small JSON key-value store (clock presets etc.) in the app's private storage. */
    Function("readStore") { name: String ->
      val f = storeFile(name)
      if (f.exists()) f.readText() else null
    }

    AsyncFunction("writeStore") { name: String, json: String ->
      storeFile(name).writeText(json)
      true
    }

    // ---- Photo picker ----
    /**
     * Opens Android's system photo picker (no storage permission needed) and resolves with a content:// URI,
     * or null if the user backs out. legacy=true uses the classic ACTION_GET_CONTENT chooser instead.
     * Uses plain startActivityForResult + OnActivityResult so it keeps working if the activity is recreated
     * (expo-image-picker's registered launchers break in that case on SDK 52).
     */
    AsyncFunction("pickImage") { legacy: Boolean, promise: Promise ->
      val activity = appContext.currentActivity ?: throw Exceptions.MissingActivity()
      pendingPick?.resolve(null) // a previous picker never returned; release it
      pendingPick = promise
      val intent =
        if (!legacy && Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
          Intent(MediaStore.ACTION_PICK_IMAGES).setType("image/*")
        } else {
          Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("image/*")
        }
      try {
        activity.startActivityForResult(intent, PICK_REQUEST)
      } catch (e: Exception) {
        pendingPick = null
        promise.reject("E_PICKER", "Could not open the photo picker: ${e.message}", e)
      }
    }.runOnQueue(Queues.MAIN)

    OnActivityResult { _, payload ->
      if (payload.requestCode != PICK_REQUEST) return@OnActivityResult
      val promise = pendingPick ?: return@OnActivityResult
      pendingPick = null
      val uri = payload.data?.data ?: payload.data?.clipData?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.uri
      promise.resolve(if (payload.resultCode == Activity.RESULT_OK) uri?.toString() else null)
    }

    // ---- AI ----
    AsyncFunction("processImage") { uri: String, maxSide: Int ->
      pipeline.process(uri, maxSide.coerceIn(512, 2560))
    }

    /** AI suggestions input: colours, subject, depth and the best clock area of a processed photo. */
    AsyncFunction("analyzeWallpaper") { sourcePath: String, depthPath: String, maskPath: String ->
      WallpaperAnalyzer.analyze(sourcePath, depthPath.ifBlank { null }, maskPath.ifBlank { null })
    }

    AsyncFunction("applyMaskStrokes") { projectDir: String, maskPath: String, strokesJson: String ->
      pipeline.applyStrokes(projectDir, maskPath, strokesJson)
    }

    AsyncFunction("rebuildForeground") { projectDir: String, maskPath: String ->
      pipeline.rebuildForeground(projectDir, maskPath)
    }

    // ---- Export ----
    /** layersJson: {"source","mid","foreground"} absolute paths. Returns the PNG path. */
    AsyncFunction("renderWallpaper") { layersJson: String, configJson: String, width: Int, height: Int, drawClock: Boolean ->
      val layers = JSONObject(layersJson)
      val bg = ImageIO.load(layers.getString("source"))
      val renderer = DepthRenderer(
        context,
        bg,
        ImageIO.loadOrNull(layers.optString("mid")),
        ImageIO.loadOrNull(layers.optString("foreground")),
        WallpaperConfig.fromJson(configJson).copy(parallax = false)
      )
      val out = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
      renderer.draw(Canvas(out), width, height, 0f, 0f, Date(), drawClock)
      val file = File(context.cacheDir, "depthify_export_${System.currentTimeMillis()}.png")
      ImageIO.savePng(out, file)
      out.recycle()
      file.absolutePath
    }

    /**
     * Always-On Display image: the subject cut-out alone on black, cropped around it, for Samsung's
     * AOD "Image" clock style (apps can't draw on the AOD themselves).
     */
    AsyncFunction("renderAodImage") { foregroundPath: String ->
      val fg = ImageIO.load(foregroundPath)
      // bounds of the visible subject
      val w = fg.width; val h = fg.height
      val px = IntArray(w * h)
      fg.getPixels(px, 0, w, 0, 0, w, h)
      var l = w; var t = h; var r = -1; var b = -1
      for (y in 0 until h) for (x in 0 until w) {
        if ((px[y * w + x] ushr 24) > 40) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y }
      }
      require(r > l && b > t) { "No subject found in this photo" }
      val pad = ((r - l).coerceAtLeast(b - t) * 0.06f).toInt()
      val side = maxOf(r - l, b - t) + pad * 2
      val out = Bitmap.createBitmap(side, side, Bitmap.Config.ARGB_8888)
      val c = Canvas(out)
      c.drawColor(android.graphics.Color.BLACK)
      c.drawBitmap(fg, (side - (r - l)) / 2f - l, (side - (b - t)) / 2f - t, android.graphics.Paint(android.graphics.Paint.FILTER_BITMAP_FLAG))
      val file = File(context.cacheDir, "depthify_aod_${System.currentTimeMillis()}.png")
      ImageIO.savePng(out, file)
      out.recycle()
      file.absolutePath
    }

    /** Auto-change wallpaper settings (see Rotation.kt). */
    Function("getRotation") {
      val f = Rotation.file(context)
      if (f.exists()) f.readText() else null
    }

    AsyncFunction("setRotation") { projectsJson: String, intervalMinutes: Int ->
      val root = File(context.filesDir, "depthify/projects").canonicalFile
      val arr = org.json.JSONArray(projectsJson)
      val clean = org.json.JSONArray()
      for (i in 0 until arr.length()) {
        val d = File(ImageIO.toPath(arr.optString(i))).canonicalFile
        if (d.parentFile == root && d.isDirectory) clean.put(d.absolutePath)
      }
      val f = Rotation.file(context)
      if (clean.length() < 2 || intervalMinutes < 0) { f.delete(); return@AsyncFunction false }
      f.writeText(JSONObject().put("projects", clean).put("interval", intervalMinutes).put("index", -1).put("last", System.currentTimeMillis()).toString())
      true
    }

    AsyncFunction("saveToGallery") { path: String ->
      val values = ContentValues().apply {
        put(MediaStore.Images.Media.DISPLAY_NAME, "Depthify_${System.currentTimeMillis()}.png")
        put(MediaStore.Images.Media.MIME_TYPE, "image/png")
        put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Depthify")
        put(MediaStore.Images.Media.IS_PENDING, 1)
      }
      val resolver = context.contentResolver
      val uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values)
        ?: throw IllegalStateException("Could not create gallery entry")
      resolver.openOutputStream(uri).use { out -> File(ImageIO.toPath(path)).inputStream().use { it.copyTo(out!!) } }
      values.clear()
      values.put(MediaStore.Images.Media.IS_PENDING, 0)
      resolver.update(uri, values, null, null)
      uri.toString()
    }

    /** target: "home" | "lock" | "both" */
    AsyncFunction("setStaticWallpaper") { path: String, target: String ->
      val wm = WallpaperManager.getInstance(context)
      val bmp = ImageIO.load(path)
      val flags = when (target) {
        "home" -> WallpaperManager.FLAG_SYSTEM
        "lock" -> WallpaperManager.FLAG_LOCK
        else -> WallpaperManager.FLAG_SYSTEM or WallpaperManager.FLAG_LOCK
      }
      wm.setBitmap(bmp, null, true, flags)
      bmp.recycle()
      true
    }

    // ---- Live wallpaper ----
    /** Copies layers + config for the service, then opens the system preview if it is not active yet. */
    AsyncFunction("applyLiveWallpaper") { layersJson: String, configJson: String, forcePicker: Boolean ->
      val ctx = context
      val layers = JSONObject(layersJson)
      File(ImageIO.toPath(layers.getString("source"))).copyTo(LiveStore.background(ctx), overwrite = true)
      copyOrDelete(layers.optString("mid"), LiveStore.mid(ctx))
      copyOrDelete(layers.optString("foreground"), LiveStore.subject(ctx))
      LiveStore.config(ctx).writeText(configJson)
      LiveStore.markSource(ctx, layers.getString("source"), layers.optString("foreground"))

      // Already the active wallpaper: the service reloads the new files next time it becomes visible.
      val alreadyActive = isLiveActive(ctx) && !forcePicker
      if (!alreadyActive) {
        val intent = Intent(WallpaperManager.ACTION_CHANGE_LIVE_WALLPAPER).apply {
          putExtra(
            WallpaperManager.EXTRA_LIVE_WALLPAPER_COMPONENT,
            ComponentName(ctx, DepthWallpaperService::class.java)
          )
        }
        val activity = appContext.currentActivity
        if (activity != null) activity.startActivity(intent)
        else ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      mapOf("openedPicker" to !alreadyActive)
    }

    Function("isLiveWallpaperActive") { isLiveActive(context) }

    /**
     * Editor autosave: when the wallpaper being edited is the one the live wallpaper shows, its new settings
     * (and brushed subject) go to the lock screen straight away, no "Update" needed. Returns true if synced.
     */
    AsyncFunction("syncLive") { layersJson: String, configJson: String ->
      val ctx = context
      val layers = JSONObject(layersJson)
      val source = layers.getString("source")
      if (!LiveStore.isSource(ctx, source) || !isLiveActive(ctx)) return@AsyncFunction false
      val fg = layers.optString("foreground")
      if (fg.isNotBlank() && fg != LiveStore.subjectSource(ctx)) {
        copyOrDelete(fg, LiveStore.subject(ctx))
        LiveStore.markSource(ctx, source, fg)
      }
      val f = LiveStore.config(ctx)
      if (!f.exists() || f.readText() != configJson) f.writeText(configJson)
      true
    }

    // ---- Gyroscope ----
    Function("startTilt") {
      if (tilt == null) {
        tilt = TiltSensor(context) { x, y ->
          val now = System.currentTimeMillis()
          if (now - lastTiltEmit >= 33) { // ~30 events/s is plenty for the preview
            lastTiltEmit = now
            sendEvent("onTilt", mapOf("x" to x, "y" to y))
          }
        }
      }
      tilt!!.start()
      tilt!!.hasGyro
    }

    Function("stopTilt") { tilt?.stop() }

    OnDestroy { tilt?.stop() }
  }

  companion object {
    private const val PICK_REQUEST = 0xD3F7
  }

  /** Only allow paths inside our own projects folder. */
  private fun safeProjectDir(path: String): File {
    val root = File(context.filesDir, "depthify/projects").canonicalFile
    val dir = File(ImageIO.toPath(path)).canonicalFile
    require(dir.parentFile == root && dir.isDirectory) { "Not a Depthify project: $path" }
    return dir
  }

  private fun storeFile(name: String): File {
    require(name.matches(Regex("[a-z0-9_-]{1,40}"))) { "Bad store name" }
    return File(context.filesDir, "depthify/store").apply { mkdirs() }.let { File(it, "$name.json") }
  }

  private fun copyOrDelete(src: String?, dest: File) {
    if (!src.isNullOrEmpty() && File(ImageIO.toPath(src)).exists()) File(ImageIO.toPath(src)).copyTo(dest, overwrite = true)
    else dest.delete()
  }

  /** Depthify is the live wallpaper on the home screen or (Android 14+, e.g. One UI) the lock screen only. */
  private fun isLiveActive(ctx: Context): Boolean {
    val wm = WallpaperManager.getInstance(ctx)
    val name = DepthWallpaperService::class.java.name
    if (wm.wallpaperInfo?.serviceName == name) return true
    return Build.VERSION.SDK_INT >= 34 &&
      runCatching { wm.getWallpaperInfo(WallpaperManager.FLAG_LOCK)?.serviceName == name }.getOrDefault(false)
  }
}
