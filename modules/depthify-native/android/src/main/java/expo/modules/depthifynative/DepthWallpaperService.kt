package expo.modules.depthifynative

import android.content.Context
import android.graphics.Canvas
import android.os.Handler
import android.os.Looper
import android.service.wallpaper.WallpaperService
import android.view.SurfaceHolder
import java.io.File
import java.util.Date

/** Where the app hands layers + config to the live wallpaper. */
object LiveStore {
  fun dir(context: Context) = File(context.filesDir, "depthify/live").apply { mkdirs() }
  fun background(context: Context) = File(dir(context), "background.jpg")
  fun mid(context: Context) = File(dir(context), "mid.png")
  fun subject(context: Context) = File(dir(context), "subject.png")
  fun config(context: Context) = File(dir(context), "config.json")
}

/**
 * Live wallpaper: a real, ticking clock that sits behind the subject, with gyroscope parallax.
 * Renders with a hardware-accelerated canvas; runs at ~45 fps only while visible and only when
 * parallax is on, otherwise it redraws once per minute.
 */
class DepthWallpaperService : WallpaperService() {

  override fun onCreateEngine(): Engine = DepthEngine()

  inner class DepthEngine : Engine() {
    private val handler = Handler(Looper.getMainLooper())
    private var renderer: DepthRenderer? = null
    private var loadedStamp = -1L
    private var visible = false
    private var tiltX = 0f
    private var tiltY = 0f
    private val tilt = TiltSensor(this@DepthWallpaperService) { x, y -> tiltX = x; tiltY = y }

    private val frame = object : Runnable {
      override fun run() {
        drawFrame()
        if (!visible) return
        val parallax = renderer?.config?.parallax == true
        val delay = if (parallax) 22L else 60_000L - (System.currentTimeMillis() % 60_000L) + 20L
        handler.postDelayed(this, delay)
      }
    }

    override fun onVisibilityChanged(isVisible: Boolean) {
      visible = isVisible
      handler.removeCallbacks(frame)
      if (isVisible) {
        reloadIfChanged()
        if (renderer?.config?.parallax == true) tilt.start()
        handler.post(frame)
      } else {
        tilt.stop()
      }
    }

    override fun onSurfaceChanged(holder: SurfaceHolder, format: Int, width: Int, height: Int) {
      super.onSurfaceChanged(holder, format, width, height)
      handler.post { drawFrame() }
    }

    override fun onSurfaceDestroyed(holder: SurfaceHolder) {
      visible = false
      handler.removeCallbacks(frame)
      tilt.stop()
      super.onSurfaceDestroyed(holder)
    }

    override fun onDestroy() {
      handler.removeCallbacks(frame)
      tilt.stop()
      super.onDestroy()
    }

    private fun reloadIfChanged() {
      val ctx = this@DepthWallpaperService
      val cfg = LiveStore.config(ctx)
      val bg = LiveStore.background(ctx)
      if (!bg.exists()) { renderer = null; return }
      val stamp = maxOf(cfg.lastModified(), bg.lastModified())
      if (stamp == loadedStamp && renderer != null) return
      loadedStamp = stamp
      renderer = DepthRenderer(
        background = ImageIO.load(bg.absolutePath),
        mid = ImageIO.loadOrNull(LiveStore.mid(ctx).absolutePath),
        subject = ImageIO.loadOrNull(LiveStore.subject(ctx).absolutePath),
        config = WallpaperConfig.fromJson(if (cfg.exists()) cfg.readText() else null)
      )
    }

    private fun drawFrame() {
      val holder = surfaceHolder
      var canvas: Canvas? = null
      try {
        canvas = try { holder.lockHardwareCanvas() } catch (_: Exception) { holder.lockCanvas() }
        if (canvas == null) return
        val r = renderer
        if (r == null) {
          canvas.drawColor(android.graphics.Color.BLACK)
        } else {
          r.draw(canvas, canvas.width, canvas.height, tiltX, tiltY, Date())
        }
      } finally {
        if (canvas != null) try { holder.unlockCanvasAndPost(canvas) } catch (_: Exception) {}
      }
    }
  }
}
