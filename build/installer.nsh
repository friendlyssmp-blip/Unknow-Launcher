; ---------------------------------------------------------------------------
; Unknow Launcher - NSIS hooks
;
; Why this file exists:
;   electron-builder's one-click updater runs the previous uninstaller before
;   copying the new files. When that uninstaller cannot rename $INSTDIR (a
;   locked app file, an orphan launcher process, antivirus or OneDrive) it
;   aborts with exit code 2 and the setup shows
;   "Failed to uninstall old application files. Please try running the
;   installer again.: 2" - the update never happens.
;
;   The hooks below instead close the launcher, and when the old uninstaller
;   still fails they remove the previous install folder themselves and carry
;   on with the installation.
;
; User data is never touched here: instances, accounts, backups and settings
; live in %APPDATA%\Unknow Launcher (app.getPath('userData')), outside $INSTDIR.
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
  ; The standalone updater also copies files into the install folder. It has no
  ; children of its own, so closing it by name is enough.
  nsExec::Exec 'taskkill /F /IM "UnknowLauncher-Updater.exe"'
  Pop $R0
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
