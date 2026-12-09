package expo.modules.depthifynative

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.graphics.Canvas
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.service.wallpaper.WallpaperService
import android.view.SurfaceHolder
import java.io.File
import java.util.Date
import java.util.TimeZone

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
 *
 * Clock sync: every frame reads the live system clock + default time zone, and a BroadcastReceiver
 * redraws immediately on TIME_TICK (every minute), manual time changes, time-zone / date / locale changes,
 * and when the screen turns on or the user unlocks. No app restart is ever needed.
 *
 * Frame pacing: ~45 fps only while visible with parallax on; otherwise exactly on every new second
 * (when seconds are shown) or every new minute. One Handler runnable only: every reschedule removes the old one.
 *
 * Wake animation: SCREEN_OFF arms it (clock held hidden), SCREEN_ON / becoming visible plays it once
 * with a ValueAnimator (WakeAnimator), which draws the frames itself while it runs.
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
    private var receiverRegistered = false
    private val wake = WakeAnimator { drawFrame() }

    private val timeReceiver = object : BroadcastReceiver() {
      override fun onReceive(context: Context?, intent: Intent?) {
        if (intent?.action == Intent.ACTION_TIMEZONE_CHANGED) {
          // Make sure java.util picks up the new zone in this process.
          TimeZone.setDefault(null)
        }
        when (intent?.action) {
          Intent.ACTION_SCREEN_OFF -> {
            renderer?.config?.let { wake.arm(it.anim) }
            handler.removeCallbacks(frame)
            handler.post { drawFrame() }
            return
          }
          Intent.ACTION_SCREEN_ON -> {
            reloadIfChanged()
            // Power button: play the wake animation if the wallpaper is already on screen (lock screen).
            if (visible && !wake.running) renderer?.config?.let { wake.play(it.anim) }
          }
          Intent.ACTION_USER_PRESENT -> reloadIfChanged()
        }
        // Redraw now and re-align the minute schedule to the (possibly new) wall clock.
        handler.removeCallbacks(frame)
        if (visible) handler.post(frame) else handler.post { drawFrame() }
      }
    }

    private val frame = object : Runnable {
      override fun run() {
        if (!wake.running) drawFrame() // while animating, the animator draws the frames
        if (!visible) return
        val cfg = renderer?.config
        val now = System.currentTimeMillis()
        val delay = when {
          cfg?.parallax == true -> 22L
          cfg != null && cfg.clock.seconds -> 1000L - (now % 1000L) + 5L
          else -> 60_000L - (now % 60_000L) + 20L
        }
        handler.postDelayed(this, delay)
      }
    }

    override fun onCreate(surfaceHolder: SurfaceHolder?) {
      super.onCreate(surfaceHolder)
      val filter = IntentFilter().apply {
        addAction(Intent.ACTION_TIME_TICK)
        addAction(Intent.ACTION_TIME_CHANGED)
        addAction(Intent.ACTION_TIMEZONE_CHANGED)
        addAction(Intent.ACTION_DATE_CHANGED)
        addAction(Intent.ACTION_LOCALE_CHANGED)
        addAction(Intent.ACTION_SCREEN_ON)
        addAction(Intent.ACTION_SCREEN_OFF)
        addAction(Intent.ACTION_USER_PRESENT)
      }
      // System broadcasts only; NOT_EXPORTED keeps other apps from poking the receiver.
      if (Build.VERSION.SDK_INT >= 33) {
        registerReceiver(timeReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
      } else {
        registerReceiver(timeReceiver, filter)
      }
      receiverRegistered = true
    }

    override fun onVisibilityChanged(isVisible: Boolean) {
      visible = isVisible
      handler.removeCallbacks(frame)
      if (isVisible) {
        reloadIfChanged()
        if (renderer?.config?.parallax == true) tilt.start()
        // Screen was off (armed): now that we're actually on screen, play it.
        if (wake.armed) renderer?.config?.let { wake.play(it.anim) }
        handler.post(frame)
      } else {
        tilt.stop()
        if (wake.running) wake.cancel()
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
      wake.cancel()
      tilt.stop()
      if (receiverRegistered) {
        runCatching { unregisterReceiver(timeReceiver) }
        receiverRegistered = false
      }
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
        context = ctx,
        background = ImageIO.load(bg.absolutePath),
        mid = ImageIO.loadOrNull(LiveStore.mid(ctx).absolutePath),
        subject = ImageIO.loadOrNull(LiveStore.subject(ctx).absolutePath),
        config = WallpaperConfig.fromJson(if (cfg.exists()) cfg.readText() else null)
      )
    }

    private fun drawFrame() {
      val holder = surfaceHolder ?: return
      var canvas: Canvas? = null
      try {
        canvas = try { holder.lockHardwareCanvas() } catch (_: Exception) { holder.lockCanvas() }
        if (canvas == null) return
        val r = renderer
        if (r == null) {
          canvas.drawColor(android.graphics.Color.BLACK)
        } else {
          r.draw(canvas, canvas.width, canvas.height, tiltX, tiltY, Date(), true, wake.state)
        }
      } catch (_: Exception) {
        // never crash the wallpaper process
      } finally {
        if (canvas != null) try { holder.unlockCanvasAndPost(canvas) } catch (_: Exception) {}
      }
    }
  }
}
