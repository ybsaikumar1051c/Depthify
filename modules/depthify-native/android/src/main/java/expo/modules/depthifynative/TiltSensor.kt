package expo.modules.depthifynative

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager

/**
 * Gyroscope-based tilt, normalised to -1..1 on each axis.
 * Uses GAME_ROTATION_VECTOR (gyro + accelerometer fusion, no magnetometer jitter);
 * falls back to the accelerometer on devices without a gyroscope.
 * The neutral pose slowly follows the phone, so parallax re-centres however the phone is held.
 */
class TiltSensor(context: Context, private val onTilt: (x: Float, y: Float) -> Unit) : SensorEventListener {

  private val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
  private val rotation: Sensor? = sm.getDefaultSensor(Sensor.TYPE_GAME_ROTATION_VECTOR)
  private val accel: Sensor? = sm.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)

  private val rotM = FloatArray(9)
  private val orient = FloatArray(3)
  private var basePitch = Float.NaN
  private var baseRoll = 0f
  private var x = 0f
  private var y = 0f

  /** Radians of tilt that map to full parallax. */
  var range = 0.35f
  /** 0..1: how quickly the neutral pose follows the phone. */
  var recenter = 0.01f
  /** 0..1: low-pass smoothing of the output. */
  var smoothing = 0.2f

  val hasGyro: Boolean get() = rotation != null

  fun start() {
    val s = rotation ?: accel ?: return
    sm.registerListener(this, s, SensorManager.SENSOR_DELAY_GAME)
  }

  fun stop() {
    sm.unregisterListener(this)
    basePitch = Float.NaN
  }

  override fun onSensorChanged(e: SensorEvent) {
    val pitch: Float
    val roll: Float
    if (e.sensor.type == Sensor.TYPE_GAME_ROTATION_VECTOR) {
      SensorManager.getRotationMatrixFromVector(rotM, e.values)
      SensorManager.getOrientation(rotM, orient)
      pitch = orient[1]
      roll = orient[2]
    } else {
      // accelerometer fallback: gravity components ≈ sin(angle) * g
      roll = (-e.values[0] / SensorManager.GRAVITY_EARTH).coerceIn(-1f, 1f)
      pitch = (e.values[1] / SensorManager.GRAVITY_EARTH).coerceIn(-1f, 1f)
    }
    if (basePitch.isNaN()) { basePitch = pitch; baseRoll = roll }
    basePitch += (pitch - basePitch) * recenter
    baseRoll += (roll - baseRoll) * recenter

    val tx = ((roll - baseRoll) / range).coerceIn(-1f, 1f)
    val ty = ((pitch - basePitch) / range).coerceIn(-1f, 1f)
    x += (tx - x) * smoothing
    y += (ty - y) * smoothing
    onTilt(x, y)
  }

  override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) = Unit
}
