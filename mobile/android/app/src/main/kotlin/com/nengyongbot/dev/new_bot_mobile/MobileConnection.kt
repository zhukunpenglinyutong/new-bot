package com.nengyongbot.dev.new_bot_mobile

import android.util.Base64
import io.flutter.plugin.common.EventChannel
import java.io.ByteArrayOutputStream
import java.io.InputStream
import java.net.Proxy
import java.net.URL
import java.security.KeyStore
import java.security.MessageDigest
import java.security.cert.CertificateException
import java.security.cert.X509Certificate
import java.security.interfaces.ECPublicKey
import javax.net.ssl.HttpsURLConnection
import javax.net.ssl.SSLContext
import javax.net.ssl.SSLException
import javax.net.ssl.TrustManagerFactory
import javax.net.ssl.X509TrustManager
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.ensureActive
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

private class ComputerTrust(private val pin: String) : X509TrustManager {
    override fun getAcceptedIssuers() = emptyArray<X509Certificate>()

    override fun checkClientTrusted(chain: Array<X509Certificate>, authType: String) {
        throw CertificateException()
    }

    override fun checkServerTrusted(chain: Array<X509Certificate>, authType: String) {
        val leaf = chain.firstOrNull() ?: throw CertificateException()
        leaf.checkValidity()
        val key = leaf.publicKey as? ECPublicKey ?: throw CertificateException()
        if (key.params.curve.field.fieldSize != 256) throw CertificateException()
        val point = ByteArray(65)
        point[0] = 4
        for ((index, coordinate) in listOf(key.w.affineX, key.w.affineY).withIndex()) {
            val bytes = coordinate.toByteArray()
            val size = minOf(32, bytes.size)
            bytes.copyInto(point, 1 + 32 * (index + 1) - size, bytes.size - size)
        }
        val actual = MessageDigest.getInstance("SHA-256").digest(point)
        if (Base64.encodeToString(actual, Base64.NO_WRAP) != pin) throw CertificateException()
        val anchors = KeyStore.getInstance(KeyStore.getDefaultType()).apply {
            load(null, null)
            setCertificateEntry("computer", leaf)
        }
        val factory = TrustManagerFactory.getInstance(TrustManagerFactory.getDefaultAlgorithm())
        factory.init(anchors)
        factory.trustManagers.filterIsInstance<X509TrustManager>().single().checkServerTrusted(chain, authType)
    }
}

internal class MobileConnection(
    private val scope: CoroutineScope,
    private val actionsOnly: Boolean
) : EventChannel.StreamHandler {
    private val prefix = "data: ".encodeToByteArray()
    private var job: Job? = null
    private var current: HttpsURLConnection? = null

    override fun onCancel(arguments: Any?) {
        job?.cancel()
        job = null
        val active = current
        current = null
        if (active != null) scope.launch(Dispatchers.IO) { active.disconnect() }
    }

    override fun onListen(arguments: Any?, events: EventChannel.EventSink) {
        onCancel(null)
        val fields = arguments as? Map<*, *> ?: return events.error("invalid", null, null)
        val operation = fields["operation"] as? String
        val host = fields["host"] as? String
        val pin = fields["pin"] as? String
        val body = (fields["body"] as? String)?.encodeToByteArray()
        val token = fields["token"] as? String
        if (host == null || !isLocal(host) || pin == null || !pin.matches(Regex("[A-Za-z0-9+/]{43}=")) ||
            body == null || body.size !in 1..16384 ||
            (if (actionsOnly) operation != "action" else operation !in listOf("pair", "bots", "forget")) ||
            (if (operation == "pair") token != null else token == null || !token.matches(Regex("[A-Za-z0-9_-]{43}")))
        ) return events.error("invalid", null, null)

        job = scope.launch {
            val request = URL("https://$host:4318/$operation").openConnection(Proxy.NO_PROXY) as HttpsURLConnection
            current = request
            try {
                withContext(Dispatchers.IO) {
                    try {
                        val tls = SSLContext.getInstance("TLS")
                        tls.init(null, arrayOf(ComputerTrust(pin)), null)
                        request.sslSocketFactory = tls.socketFactory
                        request.connectTimeout = 10000
                        request.readTimeout = if (operation == "pair") 125000 else 18000
                        request.useCaches = false
                        request.instanceFollowRedirects = false
                        request.requestMethod = "POST"
                        request.doOutput = true
                        request.setFixedLengthStreamingMode(body.size)
                        request.setRequestProperty("Content-Type", "application/json")
                        if (token != null) request.setRequestProperty("Authorization", "Bearer $token")
                        request.outputStream.use { it.write(body) }
                        val status = request.responseCode
                        val streaming = status == 200 && operation == "bots"
                        val expected = if (streaming) "text/event-stream" else "application/json"
                        require(status !in 300..399 && request.contentType?.substringBefore(';') == expected)
                        val stream = if (status >= 400) request.errorStream else request.inputStream
                        requireNotNull(stream).buffered().use { input ->
                            while (true) {
                                ensureActive()
                                val data = read(input, streaming) ?: break
                                if (streaming && (data.size < prefix.size || prefix.indices.any { data[it] != prefix[it] })) continue
                                val value = if (streaming) data.copyOfRange(prefix.size, data.size) else data
                                withContext(Dispatchers.Main) { events.success(value) }
                                if (!streaming) break
                            }
                        }
                    } finally {
                        request.disconnect()
                    }
                }
                events.endOfStream()
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                ensureActive()
                val code = when (error) {
                    is SSLException, is CertificateException -> "identity"
                    is IllegalArgumentException -> "invalid"
                    else -> "offline"
                }
                events.error(code, null, null)
                events.endOfStream()
            } finally {
                if (current === request) current = null
            }
        }
    }

    private fun read(input: InputStream, streaming: Boolean): ByteArray? {
        val data = ByteArrayOutputStream()
        while (true) {
            val next = input.read()
            if (next < 0) return if (streaming || data.size() == 0) null else data.toByteArray()
            if (streaming && next == 10) return data.toByteArray()
            require(data.size() < 1048576)
            data.write(next)
        }
    }

    private fun isLocal(host: String): Boolean {
        val parts = host.split('.').map { it.toIntOrNull() ?: return false }
        if (parts.size != 4 || parts.any { it !in 0..255 } || parts.joinToString(".") != host) return false
        return host == "127.0.0.1" || parts[0] == 10 ||
            parts[0] == 192 && parts[1] == 168 || parts[0] == 172 && parts[1] in 16..31
    }
}
