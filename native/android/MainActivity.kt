package com.smartpos.studio

import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: android.os.Bundle?) {
        registerPlugin(PosLocalDatabasePlugin::class.java)
        registerPlugin(PosCameraPermissionPlugin::class.java)
        registerPlugin(PosDocumentPrintPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
