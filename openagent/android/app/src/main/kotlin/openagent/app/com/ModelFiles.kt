package openagent.app.com

import android.content.Context
import java.io.File
import java.nio.ByteBuffer
import java.util.zip.ZipInputStream

/** Модели голоса, лица, жеста и хлопка: в лёгком APK их нет — скачиваются один раз (Настройки → Оффлайн-режим → «Модели защиты»). Если файлы уже вшиты в assets, берутся оттуда. */
object ModelFiles {
    val NAMES = listOf("yamnet.tflite", "redimnet2_b2.onnx", "mobilefacenet.onnx", "blaze_face_short_range.tflite", "gesture_recognizer.task")
    fun dir(ctx: Context) = File(ctx.filesDir, "models").also { it.mkdirs() }
    private fun inAssets(ctx: Context, n: String) = runCatching { ctx.assets.openFd(n).close(); true }.getOrDefault(false)
    fun has(ctx: Context, n: String) = File(dir(ctx), n).let { it.exists() && it.length() > 1000 } || inAssets(ctx, n)
    fun allPresent(ctx: Context) = NAMES.all { has(ctx, it) }
    fun missingMessage(n: String) = "Нет модели «$n». Скачайте: Настройки → Оффлайн-режим → «Модели защиты и хлопка»."

    fun bytes(ctx: Context, n: String): ByteArray {
        val f = File(dir(ctx), n)
        return if (f.exists() && f.length() > 1000) f.readBytes() else runCatching { ctx.assets.open(n).use { it.readBytes() } }.getOrElse { throw IllegalStateException(missingMessage(n)) }
    }
    fun direct(ctx: Context, n: String): ByteBuffer { val b = bytes(ctx, n); return ByteBuffer.allocateDirect(b.size).order(java.nio.ByteOrder.nativeOrder()).also { it.put(b); it.rewind() } }

    /** Распаковка скачанного zip с моделями (плоский архив) в папку моделей. */
    fun unpack(ctx: Context, zip: File) {
        ZipInputStream(zip.inputStream().buffered()).use { z ->
            while (true) {
                val e = z.nextEntry ?: break
                val name = File(e.name).name
                if (e.isDirectory || name !in NAMES) continue
                File(dir(ctx), "$name.tmp").also { t -> t.outputStream().use { o -> z.copyTo(o) }; t.renameTo(File(dir(ctx), name)) }
            }
        }
    }
    fun clear(ctx: Context) { NAMES.forEach { File(dir(ctx), it).delete() } }
}
