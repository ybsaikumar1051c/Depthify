package expo.modules.depthifynative

import android.content.Context
import android.graphics.Canvas
import android.graphics.Color
import android.os.Handler
import android.os.Looper
import expo.modules.kotlin.AppContext
import expo.modules.kotlin.views.ExpoView
import org.json.JSONObject
import java.util.Date
import java.util.concurrent.Executors

/**
 * In-app preview that draws with the very same DepthRenderer + WakeAnimator as the live wallpaper,
 * so the wake animations look exactly as they will on the lock screen.
 * Props: layersJson, configJson, playToken (a new value = play the wake animation once).
 */
class DepthPreviewView(context: Context, appContext: AppContext) : ExpoView(context, appContext) {
  private val main = Handler(Looper.getMainLooper())
  private var layersJson = ""
  private var config = WallpaperConfig()
  private var renderer: DepthRenderer? = null
  private var playToken = 0
  private val wake = WakeAnimator { invalidate() }

  private val ticker = object : Runnable {
    override fun run() {
      if (!wake.running) invalidate()
      main.postDelayed(this, 1000L - (System.currentTimeMillis() % 1000L) + 5L)
    }
  }

  init {
    setWillNotDraw(false)
  }

  fun setLayers(json: String) {
    if (json == layersJson) return
    layersJson = json
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return
    loader.execute {
      val r = runCatching {
        DepthRenderer(
          context = context.applicationContext,
          background = ImageIO.load(o.getString("source")),
          mid = o.optString("mid").takeIf { it.isNotBlank() }?.let { ImageIO.loadOrNull(it) },
          subject = o.optString("foreground").takeIf { it.isNotBlank() }?.let { ImageIO.loadOrNull(it) },
          config = config
        )
      }.getOrNull()
      main.post {
        if (json != layersJson) return@post // a newer set of layers arrived meanwhile
        renderer = r?.also { it.config = config }
        invalidate()
      }
    }
  }

  fun setConfig(json: String) {
    // no 3D zoom here: this page previews only the clock / date animations, the photo stays as edited
    config = runCatching { WallpaperConfig.fromJson(json) }.getOrDefault(WallpaperConfig())
      .let { it.copy(depth = it.depth.copy(zoom = 0f)) }
    renderer?.config = config
    invalidate()
  }

  fun setPlayToken(token: Int) {
    if (token == playToken) return
    playToken = token
    // Posted: a chip tap changes the animation and the token together, and the props can arrive in any
    // order. Playing after this batch of props makes it always play the animation just chosen.
    if (token > 0) main.post { if (playToken == token) wake.play(config.anim.copy(enabled = true), scene = false) }
  }

  override fun onAttachedToWindow() {
    super.onAttachedToWindow()
    main.removeCallbacks(ticker)
    main.post(ticker)
  }

  override fun onDetachedFromWindow() {
    main.removeCallbacks(ticker)
    wake.cancel()
    super.onDetachedFromWindow()
  }

  override fun onDraw(canvas: Canvas) {
    super.onDraw(canvas)
    val r = renderer
    if (r == null || width == 0 || height == 0) {
      canvas.drawColor(Color.BLACK)
      return
    }
    // No tilt here: the preview is about the clock and its animation.
    r.draw(canvas, width, height, 0f, 0f, Date(), true, wake.state)
  }

  companion object {
    private val loader = Executors.newSingleThreadExecutor()
  }
}
