package com.nengyongbot.dev.new_bot_mobile

import com.google.mlkit.vision.barcode.common.Barcode
import com.google.mlkit.vision.codescanner.GmsBarcodeScannerOptions
import com.google.mlkit.vision.codescanner.GmsBarcodeScanning
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.io.File
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

class MainActivity : FlutterActivity() {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Main.immediate)
    private val active = mutableListOf<MobileConnection>()
    private var scanning = false

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger
        val model = PhoneModel(scope)
        EventChannel(messenger, "newbot/localReply").setStreamHandler(model)
        MethodChannel(messenger, "newbot/phone").setMethodCallHandler { call, result ->
            when (call.method) {
                "database" -> result.success(File(noBackupFilesDir, "phone.db").absolutePath)
                "available" -> model.available(result)
                else -> result.notImplemented()
            }
        }
        for (slot in listOf("", "1", "2", "3")) {
            val store = PairingStore(applicationContext, slot)
            for (action in listOf(true, false)) {
                val connection = MobileConnection(scope, action)
                active.add(connection)
                val name = if (action) "action" else "connection"
                EventChannel(messenger, "newbot/$name$slot").setStreamHandler(connection)
            }
            MethodChannel(messenger, "newbot/pairing$slot").setMethodCallHandler { call, result ->
                when (call.method) {
                    "scan" -> scan(result)
                    "save", "remove", "read" -> scope.launch {
                        try {
                            val data = withContext(Dispatchers.IO) {
                                when (call.method) {
                                    "read" -> store.read()
                                    "remove" -> {
                                        store.remove()
                                        null
                                    }
                                    else -> {
                                        store.save(requireNotNull(call.arguments as? String))
                                        null
                                    }
                                }
                            }
                            result.success(data)
                        } catch (error: CancellationException) {
                            throw error
                        } catch (_: Exception) {
                            result.error("storage", null, null)
                        }
                    }
                    else -> result.notImplemented()
                }
            }
        }
    }

    private fun scan(result: MethodChannel.Result) {
        if (scanning) return result.error("camera", null, null)
        scanning = true
        try {
            val options = GmsBarcodeScannerOptions.Builder().setBarcodeFormats(Barcode.FORMAT_QR_CODE).build()
            GmsBarcodeScanning.getClient(this, options).startScan().addOnCompleteListener { task ->
                scanning = false
                if (!isDestroyed) {
                    when {
                        task.isCanceled -> result.success(null)
                        task.isSuccessful -> result.success(task.result.rawValue)
                        else -> result.error("camera", null, null)
                    }
                }
            }
        } catch (_: Exception) {
            scanning = false
            result.error("camera", null, null)
        }
    }

    override fun cleanUpFlutterEngine(flutterEngine: FlutterEngine) {
        active.forEach { it.onCancel(null) }
        active.clear()
        scope.cancel()
        super.cleanUpFlutterEngine(flutterEngine)
    }
}
