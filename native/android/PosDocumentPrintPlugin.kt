package com.smartpos.studio

import android.content.Context
import android.graphics.Color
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
    fun printHtml(call: PluginCall) {
        val html = call.getString("html")?.takeIf { it.isNotBlank() }
        val title = call.getString("title")?.trim()?.take(80)?.ifBlank { "POS Report" } ?: "POS Report"
        if (html == null) {
            call.reject("محتوى التقرير مطلوب")
            return
        }

        activity.runOnUiThread {
            val webView = WebView(context)
            webView.setBackgroundColor(Color.WHITE)
            webView.settings.javaScriptEnabled = false
            webView.settings.domStorageEnabled = false
            webView.settings.allowFileAccess = false
            webView.visibility = View.INVISIBLE

            val root = activity.window.decorView as? ViewGroup
            try {
                root?.addView(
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
                            val manager = context.getSystemService(Context.PRINT_SERVICE) as PrintManager
                            val attributes = PrintAttributes.Builder()
                                .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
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
                                        root?.removeView(webView)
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
