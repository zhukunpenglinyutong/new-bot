package com.nengyongbot.dev.new_bot_mobile

import com.google.mlkit.genai.common.FeatureStatus
import com.google.mlkit.genai.prompt.Generation
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch

internal class PhoneModel(private val scope: CoroutineScope) : EventChannel.StreamHandler {
    private var generation: Job? = null

    fun available(result: MethodChannel.Result) {
        scope.launch {
            val ready = try {
                val model = Generation.getClient()
                try {
                    model.checkStatus() == FeatureStatus.AVAILABLE
                } finally {
                    model.close()
                }
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                false
            }
            result.success(ready)
        }
    }

    override fun onListen(arguments: Any?, events: EventChannel.EventSink) {
        generation?.cancel()
        generation = scope.launch {
            try {
                require(arguments is String && arguments.length in 1..12000)
                val model = Generation.getClient()
                try {
                    check(model.checkStatus() == FeatureStatus.AVAILABLE)
                    val answer = StringBuilder()
                    model.generateContentStream(arguments).collect { chunk ->
                        val text = chunk.candidates.firstOrNull()?.text.orEmpty()
                        if (text.isNotEmpty()) {
                            answer.append(text)
                            check(answer.length <= 32000)
                            events.success(answer.toString())
                        }
                    }
                    check(answer.isNotEmpty())
                } finally {
                    model.close()
                }
                events.endOfStream()
            } catch (error: CancellationException) {
                throw error
            } catch (_: Exception) {
                events.error("unavailable", null, null)
                events.endOfStream()
            }
        }
    }

    override fun onCancel(arguments: Any?) {
        generation?.cancel()
        generation = null
    }
}
