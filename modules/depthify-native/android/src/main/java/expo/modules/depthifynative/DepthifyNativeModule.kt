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

    Function("getModelStatus") { pipeline.modelStatus() }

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
    AsyncFunction("applyLiveWallpaper") { layersJson: String, configJson: String ->
      val ctx = context
      val layers = JSONObject(layersJson)
      File(ImageIO.toPath(layers.getString("source"))).copyTo(LiveStore.background(ctx), overwrite = true)
      copyOrDelete(layers.optString("mid"), LiveStore.mid(ctx))
      copyOrDelete(layers.optString("foreground"), LiveStore.subject(ctx))
      LiveStore.config(ctx).writeText(configJson)

      // Already the active wallpaper: the service reloads the new files next time it becomes visible.
      val alreadyActive = isLiveActive(ctx)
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

  private fun copyOrDelete(src: String?, dest: File) {
    if (!src.isNullOrEmpty() && File(ImageIO.toPath(src)).exists()) File(ImageIO.toPath(src)).copyTo(dest, overwrite = true)
    else dest.delete()
  }

  private fun isLiveActive(ctx: Context): Boolean =
    WallpaperManager.getInstance(ctx).wallpaperInfo?.serviceName == DepthWallpaperService::class.java.name
}
