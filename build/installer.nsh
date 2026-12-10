!include "LogicLib.nsh"
!include "WinVer.nsh"

!macro customInstall
  StrCpy $0 0
  ${IfNot} ${AtLeastWin8}
    ; This is a 32-bit NSIS installer on 64-bit Windows 7.
    ; Sysnative bypasses WOW64 redirection to the native x64 System32 directory.
    IfFileExists "$WINDIR\\Sysnative\\ucrtbase.dll" win7_ucrt_ready
    SetOutPath "$PLUGINSDIR"
    File /oname=Windows6.1-KB2999226-x64.msu "${BUILD_RESOURCES_DIR}\\Windows6.1-KB2999226-x64.msu"
    DetailPrint "Installing Microsoft Universal C Runtime update (KB2999226)..."
    ExecWait '"$WINDIR\\Sysnative\\wusa.exe" "$PLUGINSDIR\\Windows6.1-KB2999226-x64.msu" /quiet /norestart' $0
    IfFileExists "$WINDIR\\Sysnative\\ucrtbase.dll" win7_ucrt_ready
    MessageBox MB_ICONSTOP|MB_OK "DAVINCI POS requires the Microsoft Universal C Runtime on Windows 7 SP1 x64. Windows could not verify KB2999226 after installation (installer result: $0). Install the Windows 7 servicing stack and SHA-2 updates if required, restart Windows, then run this installer again. DAVINCI POS has not been configured to run on this computer."
    Abort
  win7_ucrt_ready:
    ${If} $0 == 3010
      MessageBox MB_ICONINFORMATION|MB_OK "The Windows 7 Universal C Runtime was installed. Restart Windows before starting DAVINCI POS."
    ${EndIf}
  ${EndIf}
!macroend
