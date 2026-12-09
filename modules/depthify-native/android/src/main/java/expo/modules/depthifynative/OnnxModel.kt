package expo.modules.depthifynative

import ai.onnxruntime.OnnxTensor
import ai.onnxruntime.OrtEnvironment
import ai.onnxruntime.OrtSession
import ai.onnxruntime.TensorInfo
import android.content.Context
import android.graphics.Bitmap
import android.util.Log
import java.nio.FloatBuffer

/**
 * Thin wrapper around an ONNX model shipped in the APK assets.
 * Runs fully offline on the CPU. Sessions are cached per asset for the life of the process.
 *
 * Expected model contract (true for MiDaS-small and U2-Netp):
 *   input  : float32 NCHW [1, 3, H, W], ImageNet-normalised RGB
 *   output0: float32 [1, H', W'] or [1, 1, H', W']
 */
class OnnxModel(private val context: Context, private val assetPath: String, private val fallbackSize: Int) {

  data class Output(val values: FloatArray, val width: Int, val height: Int)

  companion object {
    private const val TAG = "DepthifyOnnx"
    private val sessions = HashMap<String, OrtSession>()
    private val env: OrtEnvironment by lazy { OrtEnvironment.getEnvironment() }
    private val MEAN = floatArrayOf(0.485f, 0.456f, 0.406f)
    private val STD = floatArrayOf(0.229f, 0.224f, 0.225f)
  }

  fun isAvailable(): Boolean = try {
    context.assets.openFd(assetPath).close(); true
  } catch (_: Exception) {
    try { context.assets.open(assetPath).close(); true } catch (_: Exception) { false }
  }

  private fun session(): OrtSession? = synchronized(sessions) {
    sessions[assetPath]?.let { return it }
    if (!isAvailable()) return null
    return try {
      val bytes = context.assets.open(assetPath).use { it.readBytes() }
      val opts = OrtSession.SessionOptions().apply {
        setIntraOpNumThreads(Runtime.getRuntime().availableProcessors().coerceIn(2, 4))
        setOptimizationLevel(OrtSession.SessionOptions.OptLevel.ALL_OPT)
      }
      env.createSession(bytes, opts).also { sessions[assetPath] = it }
    } catch (e: Exception) {
      Log.e(TAG, "Failed to load $assetPath", e)
      null
    }
  }

  /** Returns min-max normalised output (0..1), or null when the model is missing/failed. */
  fun run(bitmap: Bitmap): Output? {
    val s = session() ?: return null
    val inputName = s.inputNames.first()
    val shape = (s.inputInfo[inputName]!!.info as TensorInfo).shape
    val h = shape.getOrNull(2)?.toInt()?.takeIf { it > 0 } ?: fallbackSize
    val w = shape.getOrNull(3)?.toInt()?.takeIf { it > 0 } ?: fallbackSize

    val scaled = Bitmap.createScaledBitmap(bitmap, w, h, true)
    val px = IntArray(w * h)
    scaled.getPixels(px, 0, w, 0, 0, w, h)
    if (scaled !== bitmap) scaled.recycle()

    val plane = w * h
    val buf = FloatBuffer.allocate(3 * plane)
    for (i in 0 until plane) {
      val c = px[i]
      buf.put(i, (((c shr 16) and 0xFF) / 255f - MEAN[0]) / STD[0])
      buf.put(plane + i, (((c shr 8) and 0xFF) / 255f - MEAN[1]) / STD[1])
      buf.put(2 * plane + i, ((c and 0xFF) / 255f - MEAN[2]) / STD[2])
    }

    return try {
      OnnxTensor.createTensor(env, buf, longArrayOf(1, 3, h.toLong(), w.toLong())).use { input ->
        s.run(mapOf(inputName to input)).use { result ->
          val out = result.get(0) as OnnxTensor
          val oShape = out.info.shape
          val oh = oShape[oShape.size - 2].toInt()
          val ow = oShape[oShape.size - 1].toInt()
          val fb = out.floatBuffer
          val values = FloatArray(ow * oh) { fb.get(it) }
          normalise(values)
          Output(values, ow, oh)
        }
      }
    } catch (e: Exception) {
      Log.e(TAG, "Inference failed for $assetPath", e)
      null
    }
  }

  private fun normalise(v: FloatArray) {
    var lo = Float.MAX_VALUE
    var hi = -Float.MAX_VALUE
    for (x in v) { if (x < lo) lo = x; if (x > hi) hi = x }
    val range = (hi - lo).takeIf { it > 1e-6f } ?: 1f
    for (i in v.indices) v[i] = (v[i] - lo) / range
  }
}
