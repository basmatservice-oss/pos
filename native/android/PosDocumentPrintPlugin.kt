package com.smartpos.studio

import android.content.Context
import android.graphics.Color
import android.os.Build
import android.os.Environment
import android.content.ContentValues
import android.provider.MediaStore
import java.io.File
import java.io.FileOutputStream
import android.os.Handler
import android.os.Looper
import android.print.PrintAttributes
import android.print.PrintManager
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.webkit.WebViewClient
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin

@CapacitorPlugin(name = "PosDocumentPrint")
class PosDocumentPrintPlugin : Plugin() {
    @PluginMethod
    fun saveCsv(call: PluginCall) {
        val fileName = call.getString("fileName")?.trim()?.takeIf { it.isNotBlank() } ?: "POS-Report.csv"
        val content = call.getString("content")
        if (content == null) {
            call.reject("محتوى ملف CSV مطلوب")
            return
        }
        try {
            val resolver = context.contentResolver
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                    put(MediaStore.MediaColumns.MIME_TYPE, "text/csv")
                    put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                    put(MediaStore.MediaColumns.IS_PENDING, 1)
                }
                val uri = resolver.insert(MediaStore.Files.getContentUri("external"), values)
                    ?: throw IllegalStateException("تعذر إنشاء ملف CSV في التنزيلات")
                resolver.openOutputStream(uri)?.use { output ->
                    output.write(content.toByteArray(Charsets.UTF_8))
                    output.flush()
                } ?: throw IllegalStateException("تعذر فتح ملف CSV للكتابة")
                val completed = ContentValues().apply {
                    put(MediaStore.MediaColumns.IS_PENDING, 0)
                }
                resolver.update(uri, completed, null, null)
                call.resolve(JSObject().put("saved", true).put("uri", uri.toString()))
            } else {
                val directory = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS)
                    ?: context.filesDir
                if (!directory.exists() && !directory.mkdirs()) {
                    throw IllegalStateException("تعذر إنشاء مجلد التنزيلات")
                }
                val safeName = fileName.replace(Regex("[^A-Za-z0-9._-]"), "_")
                val outputFile = File(directory, safeName)
                FileOutputStream(outputFile).use { output ->
                    output.write(content.toByteArray(Charsets.UTF_8))
                    output.flush()
                }
                call.resolve(JSObject().put("saved", true).put("uri", outputFile.absolutePath))
            }
        } catch (error: Exception) {
            call.reject("تعذر حفظ ملف CSV: " + (error.message ?: error.javaClass.simpleName), error)
        }
    }

    @PluginMethod
    fun printHtml(call: PluginCall) {
        val html = call.getString("html")?.takeIf { it.isNotBlank() }
        val title = call.getString("title")?.trim()?.take(80)?.ifBlank { "POS Report" } ?: "POS Report"
        if (html == null) {
            call.reject("محتوى التقرير مطلوب")
            return
        }

        activity.runOnUiThread {
            val root = activity.window.decorView as? ViewGroup
            if (root == null) {
                call.reject("تعذر الوصول إلى نافذة التطبيق لطباعة التقرير")
                return@runOnUiThread
            }
            val webView = WebView(activity)
            webView.setBackgroundColor(Color.WHITE)
            webView.settings.javaScriptEnabled = false
            webView.settings.domStorageEnabled = false
            webView.settings.allowFileAccess = false
            webView.alpha = 0f
            webView.isClickable = false
            webView.isFocusable = false
            webView.importantForAccessibility = View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS

            try {
                root.addView(
                    webView,
                    ViewGroup.LayoutParams(
                        ViewGroup.LayoutParams.MATCH_PARENT,
                        ViewGroup.LayoutParams.MATCH_PARENT
                    )
                )
                var printStarted = false
                webView.webViewClient = object : WebViewClient() {
                    override fun onPageFinished(view: WebView?, url: String?) {
                        if (printStarted || view == null) return
                        printStarted = true
                        try {
                            val manager = activity.getSystemService(Context.PRINT_SERVICE) as PrintManager
                            val mediaSize = if (call.getBoolean("landscape", false) == true) {
                                PrintAttributes.MediaSize.ISO_A4.asLandscape()
                            } else {
                                PrintAttributes.MediaSize.ISO_A4.asPortrait()
                            }
                            val attributes = PrintAttributes.Builder()
                                .setMediaSize(mediaSize)
                                .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                                .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                .build()
                            val job = manager.print(title, view.createPrintDocumentAdapter(title), attributes)
                            call.resolve(JSObject().put("started", true))

                            val handler = Handler(Looper.getMainLooper())
                            var attempts = 0
                            val cleanup = object : Runnable {
                                override fun run() {
                                    attempts += 1
                                    if (job.isCompleted || job.isCancelled || job.isFailed || attempts >= 600) {
                                        root.removeView(webView)
                                        webView.stopLoading()
                                        webView.destroy()
                                    } else {
                                        handler.postDelayed(this, 1000)
                                    }
                                }
                            }
                            handler.postDelayed(cleanup, 1000)
                        } catch (error: Exception) {
                            root?.removeView(webView)
                            webView.stopLoading()
                            webView.destroy()
                            call.reject("تعذر فتح نافذة طباعة التقرير: " + (error.message ?: error.javaClass.simpleName), error)
                        }
                    }
                }
                webView.loadDataWithBaseURL("https://localhost/", html, "text/html", "UTF-8", null)
            } catch (error: Exception) {
                root?.removeView(webView)
                webView.destroy()
                call.reject("تعذر تجهيز مستند التقرير: " + (error.message ?: error.javaClass.simpleName), error)
            }
        }
    }
}
