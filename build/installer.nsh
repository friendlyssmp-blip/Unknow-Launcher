; ---------------------------------------------------------------------------
; Unknow Launcher - NSIS hooks
;
; Why this file exists:
;   The same Setup.exe installs, updates and repairs the launcher. Before this
;   file, a one-click setup replaced whatever was installed without saying
;   which version it had found, and electron-builder's upgrade step aborted
;   with
;   "Failed to uninstall old application files. Please try running the
;   installer again.: 2" whenever the previous uninstaller could not rename
;   $INSTDIR (a locked file, an orphan launcher process, antivirus, OneDrive).
;
;   The hooks below add the version decision (update / repair / downgrade) and
;   keep the upgrade tolerant: when the old uninstaller still fails, the setup
;   removes the previous install folder itself and carries on.
;
; User data is never touched here: instances, accounts, backups and settings
; live in %APPDATA%\UnknowLauncher (app.getPath('userData')), outside $INSTDIR.
; ---------------------------------------------------------------------------

; Every step is appended to this file so a failed setup can be diagnosed.
!define UNKNOW_SETUP_LOG "$TEMP\unknow-launcher-setup.log"

!macro unknowLog MESSAGE
  Push $9
  ClearErrors
  FileOpen $9 "${UNKNOW_SETUP_LOG}" a
  ${IfNot} ${Errors}
    FileSeek $9 0 END
    FileWrite $9 "${MESSAGE}$\r$\n"
    FileClose $9
  ${EndIf}
  Pop $9
!macroend

; The version decision only exists in the installer. The uninstaller build
; compiles this file too, and an unused function there is a warning that
; electron-builder turns into a build error.
!ifndef BUILD_UNINSTALLER

; Splits a dotted version ($R8) into up to four numbers ($0..$3). Missing
; components count as 0, so "0.7" and "0.7.0" are the same version and an
; unreadable component never aborts the setup.
Function unknowParseVersion
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R6
  Push $R7

  StrCpy $0 0
  StrCpy $1 0
  StrCpy $2 0
  StrCpy $3 0
  StrCpy $R1 $R8
  StrCpy $R2 0
  StrCpy $R3 ""
  StrCpy $R4 0

  unknowParseLoop:
    StrCpy $R6 $R1 1 $R2
    StrCmp $R6 "" unknowParseEnd
    StrCmp $R6 "." unknowParseEnd
    StrCpy $R3 "$R3$R6"
    IntOp $R2 $R2 + 1
    Goto unknowParseLoop

  unknowParseEnd:
    StrCmp $R3 "" unknowParseNext
    IntOp $R7 $R3 + 0
    StrCmp $R4 0 unknowParseSlot0
    StrCmp $R4 1 unknowParseSlot1
    StrCmp $R4 2 unknowParseSlot2
    StrCmp $R4 3 unknowParseSlot3
    Goto unknowParseNext
  unknowParseSlot0:
    StrCpy $0 $R7
    Goto unknowParseNext
  unknowParseSlot1:
    StrCpy $1 $R7
    Goto unknowParseNext
  unknowParseSlot2:
    StrCpy $2 $R7
    Goto unknowParseNext
  unknowParseSlot3:
    StrCpy $3 $R7
    Goto unknowParseNext

  unknowParseNext:
    StrCpy $R3 ""
    IntOp $R4 $R4 + 1
    StrCmp $R6 "" unknowParseDone
    IntOp $R2 $R2 + 1
    Goto unknowParseLoop

  unknowParseDone:
  Pop $R7
  Pop $R6
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
FunctionEnd

; Compares the installed version ($R8) with the version inside this setup
; ($R9) and leaves -1 (older), 0 (same) or 1 (newer) in $R0.
Function unknowCompareVersion
  Push $R1
  Push $R2
  Push $R3
  Push $R4
  Push $R6
  Push $R7

  Call unknowParseVersion
  StrCpy $5 $0
  StrCpy $6 $1
  StrCpy $7 $2
  StrCpy $8 $3

  StrCpy $R8 $R9
  Call unknowParseVersion

  StrCpy $R0 0
  IntCmp $5 $0 0 unknowOlder unknowNewer
  IntCmp $6 $1 0 unknowOlder unknowNewer
  IntCmp $7 $2 0 unknowOlder unknowNewer
  IntCmp $8 $3 unknowSame unknowOlder unknowNewer

  unknowOlder:
    StrCpy $R0 -1
    Goto unknowCompareDone
  unknowNewer:
    StrCpy $R0 1
    Goto unknowCompareDone
  unknowSame:
    StrCpy $R0 0

  unknowCompareDone:
  Pop $R7
  Pop $R6
  Pop $R4
  Pop $R3
  Pop $R2
  Pop $R1
FunctionEnd

; The launcher's own updater runs this setup with --updated; it already asked
; the user, so the version prompt must not appear a second time.
Function unknowCmdlineHasUpdated
  Push $R1
  Push $R2
  Push $R3

  StrCpy $R0 0
  StrLen $R1 "$CMDLINE"
  StrCpy $R2 0

  unknowCmdlineLoop:
    StrCpy $R3 "$CMDLINE" 9 $R2
    StrCmp $R3 "--updated" unknowCmdlineFound
    IntCmp $R2 $R1 unknowCmdlineDone 0 unknowCmdlineDone
    IntOp $R2 $R2 + 1
    Goto unknowCmdlineLoop

  unknowCmdlineFound:
    StrCpy $R0 1

  unknowCmdlineDone:
  Pop $R3
  Pop $R2
  Pop $R1
FunctionEnd

; Asks before replacing an installed launcher. Silent installs (/S, used by
; the in-app updater) skip every dialog and install straight away.
!macro unknowVersionGate
  ${IfNot} ${Silent}
    Call unknowCmdlineHasUpdated
    ${If} $R0 == 1
      !insertmacro unknowLog "[version] started by the launcher updater, no prompt"
    ${Else}
      StrCpy $R8 ""
      ReadRegStr $R8 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${If} $R8 == ""
        ReadRegStr $R8 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${EndIf}
      ${If} $R8 == ""
        ReadRegStr $R8 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${EndIf}

      ${If} $R8 == ""
        !insertmacro unknowLog "[version] no installed version in the registry, fresh install"
      ${Else}
        !insertmacro unknowLog "[version] installed v$R8, this setup is v${VERSION}"
        StrCpy $R9 "${VERSION}"
        Call unknowCompareVersion

        ${If} $R0 < 0
          MessageBox MB_OKCANCEL|MB_ICONQUESTION "Update Unknow Launcher from v$R8 to v${VERSION}?$\r$\n$\r$\nOK updates the launcher in place and keeps your instances, accounts, settings and backups.$\r$\nCancel closes the setup and keeps v$R8." IDOK unknowGateUpdate IDCANCEL unknowGateCancel
        ${ElseIf} $R0 > 0
          MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION|MB_DEFBUTTON2 "This setup is v${VERSION}, older than the installed v$R8.$\r$\n$\r$\nInstalling it downgrades the launcher. OK continues, Cancel keeps v$R8." IDOK unknowGateDowngrade IDCANCEL unknowGateCancel
        ${Else}
          MessageBox MB_OKCANCEL|MB_ICONQUESTION "Unknow Launcher v${VERSION} is already installed.$\r$\n$\r$\nOK repairs the installation by copying the same version again.$\r$\nCancel closes the setup." IDOK unknowGateRepair IDCANCEL unknowGateCancel
        ${EndIf}
      ${EndIf}
    ${EndIf}
  ${EndIf}
  Goto unknowGateEnd

  unknowGateUpdate:
    !insertmacro unknowLog "[version] user chose to update v$R8 to v${VERSION}"
    Goto unknowGateEnd
  unknowGateDowngrade:
    !insertmacro unknowLog "[version] user confirmed the downgrade from v$R8 to v${VERSION}"
    Goto unknowGateEnd
  unknowGateRepair:
    !insertmacro unknowLog "[version] user chose to repair v${VERSION}"
    Goto unknowGateEnd
  unknowGateCancel:
    !insertmacro unknowLog "[version] cancelled at the version prompt"
    !insertmacro quitSuccess

  unknowGateEnd:
!macroend

!endif

; ${__DATE__}/${__TIME__} are the build time of the setup, not the run time: the
; version below identifies which installer actually ran. A missing uninstaller
; (interrupted install, antivirus, OneDrive) is logged but never blocks the
; upgrade: electron-builder skips that step and the new files overwrite.
!macro customInit
  !insertmacro unknowLog "--- Unknow Launcher setup ${VERSION} starting, target: $INSTDIR ---"
  ${IfNot} ${FileExists} "$INSTDIR\Uninstall ${PRODUCT_NAME}.exe"
    ${If} ${FileExists} "$INSTDIR\*.*"
      !insertmacro unknowLog "[install] no uninstaller in $INSTDIR, overwriting the old files"
    ${EndIf}
  ${EndIf}
  !insertmacro unknowVersionGate
!macroend

; Last hook of the install section: without it a setup that stops halfway looks
; exactly like one that finished, which is how a failed update stayed silent.
!macro customInstall
  !insertmacro unknowLog "[install] ${VERSION} installed into $INSTDIR"
!macroend

; Runs before the old files are uninstalled: a launcher left open (or hidden in
; the tray) holds its .exe/.dll files and makes the uninstall fail.
;
; This runs exactly once, with no loop: a clean close first, a bounded wait, a
; forced close of the launcher image, and a single Retry/Cancel dialog if it is
; somehow still alive. Every external command goes through nsExec, which never
; shows a console window.
;
; Never pass /T here. The launcher spawns Minecraft (java.exe) as a child
; process, so /T walks that tree and kills the running game along with the
; launcher. Only the launcher image is closed, the detached JVM keeps running
; and the new build adopts it on start (reconcileRunningGames).
!macro customCheckAppRunning
  !insertmacro unknowLog "[app] closing running instances of ${APP_EXECUTABLE_FILENAME} (game processes are left running)"
  DetailPrint "Closing Unknow Launcher so its files can be replaced..."
  ; 1. Clean close: the launcher releases its watchers and settings on quit.
  nsExec::Exec 'taskkill /IM "${APP_EXECUTABLE_FILENAME}"'
  Pop $R0
  !insertmacro unknowLog "[app] graceful close exit: $R0"
  Sleep 1500
  ; 2. Forced close of the launcher image only (never its process tree).
  nsExec::Exec 'taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"'
  Pop $R0
  !insertmacro unknowLog "[app] forced close exit: $R0"
  Sleep 1200
  ; 3. One check and, at most, one dialog. The image name is exact, so the
  ;    running setup can never match this query.
  nsExec::ExecToStack 'cmd /c tasklist /FI "IMAGENAME eq ${APP_EXECUTABLE_FILENAME}" /NH | find /I "${APP_EXECUTABLE_FILENAME}"'
  Pop $R0
  Pop $R1
  ${If} $R0 == 0
    !insertmacro unknowLog "[app] launcher still running after the forced close"
    MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "Unknow Launcher is still open, so its files cannot be replaced.$\r$\nClose it from the tray and press Retry." IDRETRY unknowGuardRetry
    !insertmacro unknowLog "[app] cancelled: the launcher is still running"
    Abort
    unknowGuardRetry:
    nsExec::Exec 'taskkill /F /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $R0
    !insertmacro unknowLog "[app] retry close exit: $R0"
    Sleep 1200
  ${EndIf}
!macroend

; Replaces the default "uninstall failed, quit" behaviour. $R0 holds the exit
; code of the previous uninstaller; anything other than 0 means it aborted.
!macro customUnInstallCheck
  ${If} $R0 != 0
    !insertmacro unknowLog "[uninstall] previous uninstaller returned $R0 - cleaning $INSTDIR instead"
    DetailPrint "The previous uninstaller returned $R0. Removing the old files instead..."
    RMDir /r "$INSTDIR"
    Sleep 600
    ${If} ${FileExists} "$INSTDIR\*.*"
      ; One more attempt: a just-closed process may still hold a handle.
      !insertmacro unknowLog "[uninstall] first cleanup left files, retrying"
      Sleep 1500
      RMDir /r "$INSTDIR"
    ${EndIf}
    ${If} ${FileExists} "$INSTDIR\*.*"
      !insertmacro unknowLog "[uninstall] files still locked - continuing, setup overwrites what it can"
    ${Else}
      !insertmacro unknowLog "[uninstall] previous install folder removed"
    ${EndIf}
  ${Else}
    !insertmacro unknowLog "[uninstall] previous uninstaller finished cleanly"
  ${EndIf}
!macroend

; Per-machine installs also look at the current user's key.
!macro customUnInstallCheckCurrentUser
  !insertmacro customUnInstallCheck
!macroend
