;Inspired by:
; https://gist.github.com/bogdibota/062919938e1ed388b3db5ea31f52955c
; https://stackoverflow.com/questions/34177547/detect-if-visual-c-redistributable-for-visual-studio-2013-is-installed
; https://stackoverflow.com/a/54391388
; https://github.com/GitCommons/cpp-redist-nsis/blob/main/installer.nsh

;Find latests downloads here:
; https://learn.microsoft.com/en-us/cpp/windows/latest-supported-vc-redist

!include LogicLib.nsh
!include x64.nsh
!include FileFunc.nsh

; https://github.com/electron-userland/electron-builder/issues/1122
!ifndef BUILD_UNINSTALLER
  ; Check VC++ Redistributable based on architecture stored in $1
  Function checkVCRedist
    ${If} $1 == "arm64"
      ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\ARM64" "Installed"
    ${Else}
      ReadRegDWORD $0 HKLM "SOFTWARE\Microsoft\VisualStudio\14.0\VC\Runtimes\x64" "Installed"
    ${EndIf}
  FunctionEnd

  Function checkArchitectureCompatibility
    ; Initialize variables
    StrCpy $0 "0"  ; Default to incompatible
    StrCpy $1 ""   ; System architecture
    StrCpy $3 ""   ; App architecture

    ; Check system architecture using built-in NSIS functions
    ${If} ${RunningX64}
      ; Check if it's ARM64 by looking at processor architecture
      ReadEnvStr $2 "PROCESSOR_ARCHITECTURE"
      ReadEnvStr $4 "PROCESSOR_ARCHITEW6432"

      ${If} $2 == "ARM64"
      ${OrIf} $4 == "ARM64"
        StrCpy $1 "arm64"
      ${Else}
        StrCpy $1 "x64"
      ${EndIf}
    ${Else}
      StrCpy $1 "x86"
    ${EndIf}

    ; Determine app architecture based on build variables
    !ifdef APP_ARM64_NAME
      !ifndef APP_64_NAME
        StrCpy $3 "arm64"  ; App is ARM64 only
      !endif
    !endif
    !ifdef APP_64_NAME
      !ifndef APP_ARM64_NAME
        StrCpy $3 "x64"    ; App is x64 only
      !endif
    !endif
    !ifdef APP_64_NAME
      !ifdef APP_ARM64_NAME
        StrCpy $3 "universal"  ; Both architectures available
      !endif
    !endif

    ; If no architecture variables are defined, assume x64
    ${If} $3 == ""
      StrCpy $3 "x64"
    ${EndIf}

    ; Compare system and app architectures
    ${If} $3 == "universal"
      ; Universal build, compatible with all architectures
      StrCpy $0 "1"
    ${ElseIf} $1 == $3
      ; Architectures match
      StrCpy $0 "1"
    ${Else}
      ; Architectures don't match
      StrCpy $0 "0"
    ${EndIf}
  FunctionEnd
!endif

; ---------------------------------------------------------------------------
; Installation folder safety net
;
; $INSTDIR is resolved by initMultiUser from InstallLocation in the registry (or from a
; /D= switch). When that value is missing, empty, or a bare drive root, every RMDir and
; Rename below would run against the drive instead of the application folder - which is
; how an earlier build deleted a user profile. No destructive step may run before this
; macro has accepted the path.
; ---------------------------------------------------------------------------
!define INSTALL_DIR_MIN_LEN 6

!macro installDirUnsafe context
  ; Reached only from assertInstallDirSafe. Abort regardless of silent mode: a MessageBox
  ; is suppressed when /S is used, but Abort is not.
  MessageBox MB_ICONSTOP|MB_OK "$\r$\n\
    ${PRODUCT_NAME} stopped for safety.$\r$\n$\r$\n\
    The installation folder could not be validated.$\r$\n\
    Check: ${context}. Value: [$INSTDIR].$\r$\n$\r$\n\
    Continuing could delete files outside the application, so nothing was changed.$\r$\n\
    Reinstall into a folder such as D:\Tianshu and try again." /SD IDOK
  SetErrorLevel 2
  Abort
!macroend

!macro assertInstallDirSafe context
  ; Tolerate a trailing separator so the shape checks below are unambiguous.
  StrCpy $R9 "$INSTDIR" "" -1
  ${If} $R9 == "\"
    StrCpy $INSTDIR "$INSTDIR" -1
  ${EndIf}

  ${If} $INSTDIR == ""
    !insertmacro installDirUnsafe "${context}"
  ${EndIf}

  ; Must look like <drive>:\... - neither a bare drive root nor a UNC path.
  StrCpy $R7 "$INSTDIR" 1 1
  StrCpy $R6 "$INSTDIR" 1 2
  ${If} $R7 != ":"
    !insertmacro installDirUnsafe "${context}"
  ${EndIf}
  ${If} $R6 != "\"
    !insertmacro installDirUnsafe "${context}"
  ${EndIf}

  ; A drive root ("D:\") has no folder segment past the separator; requiring at least one
  ; makes the difference between an application folder and the whole volume.
  StrLen $R5 "$INSTDIR"
  ${If} $R5 < ${INSTALL_DIR_MIN_LEN}
    !insertmacro installDirUnsafe "${context}"
  ${EndIf}

  ; Shape alone still allows "some other real folder". A directory that already has content
  ; counts as ours only when it holds the application executable - or the data folder a
  ; previous install left behind, which is a legitimate reinstall target. An empty or missing
  ; directory is a fresh install with nothing to delete, so it passes.
  ;
  ; The enumeration is deliberate: ${FileExists} "$INSTDIR\*.*" also reports true for an
  ; empty directory, and FindFirst may hand back "." as the first entry, so the loop below
  ; looks for the first real entry before deciding anything.
  StrCpy $R3 ""
  FindFirst $R1 $R2 "$INSTDIR\*.*"
  ${Do}
    ${If} $R2 == ""
      ${ExitDo}
    ${EndIf}
    ${If} $R2 != "."
    ${AndIf} $R2 != ".."
      StrCpy $R3 $R2
      ${ExitDo}
    ${EndIf}
    FindNext $R1 $R2
  ${Loop}
  FindClose $R1
  ${If} $R3 != ""
    ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
    ${AndIfNot} ${FileExists} "$INSTDIR\data\*.*"
      !insertmacro installDirUnsafe "${context}"
    ${EndIf}
  ${EndIf}
!macroend

; ---------------------------------------------------------------------------
; Keeping the profile across an upgrade
;
; The app keeps its data in $INSTDIR\data, and the electron-builder NSIS uninstaller
; removes $INSTDIR recursively when it replaces an existing version. Anything inside
; $INSTDIR is therefore gone by the time the new files are extracted, so the folder is
; moved out of $INSTDIR before the removal and moved back after the extraction. It parks
; next to the installation, on the same volume, so the move is a rename however large the
; profile is.
;
; The app repeats the move back on startup, which covers an install that is cancelled
; between the two steps - see src/main/core/preboot/userDataLocation.ts.
; ---------------------------------------------------------------------------
!define INSTALL_DATA_DIR "$INSTDIR\data"
!define PARKED_DATA_DIR "$INSTDIR\..\Tianshu-DataKeep"

!macro parkInstallDataDir
  !insertmacro assertInstallDirSafe "parkInstallDataDir"
  ${If} ${FileExists} "${INSTALL_DATA_DIR}\*.*"
    ${IfNot} ${FileExists} "${PARKED_DATA_DIR}\*.*"
      ClearErrors
      Rename "${INSTALL_DATA_DIR}" "${PARKED_DATA_DIR}"
      ${If} ${Errors}
        ; Not cosmetic: carrying on would let the uninstaller delete the profile.
        MessageBox MB_ICONSTOP|MB_OK "$\r$\n\
          The existing data folder could not be moved aside:$\r$\n\
          ${INSTALL_DATA_DIR}$\r$\n$\r$\n\
          This update would delete its contents, so the installation was stopped.$\r$\n$\r$\n\
          Close ${PRODUCT_NAME}, then run this installer again." /SD IDOK
        SetErrorLevel 2
        Abort
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

!macro restoreInstallDataDir
  !insertmacro assertInstallDirSafe "restoreInstallDataDir"
  ${If} ${FileExists} "${PARKED_DATA_DIR}\*.*"
    ; The installer ships no data folder of its own, so this only ever clears a stub.
    RMDir /r "${INSTALL_DATA_DIR}"
    ClearErrors
    Rename "${PARKED_DATA_DIR}" "${INSTALL_DATA_DIR}"
    ${If} ${Errors}
      ; The profile is intact next to the installation and the app moves it back on the
      ; next start, so this is a warning rather than a reason to undo the install.
      MessageBox MB_ICONEXCLAMATION|MB_OK "$\r$\n\
        ${PRODUCT_NAME} was installed, but the existing data folder could not be moved back:$\r$\n\
        ${PARKED_DATA_DIR}$\r$\n$\r$\n\
        It will be restored automatically the next time ${PRODUCT_NAME} starts."
    ${EndIf}
  ${EndIf}
!macroend

; A standalone uninstall from Explorer never runs customInit, so the same guard has to
; sit in front of the uninstaller removal. Aborting here leaves the app in place rather
; than guessing at a folder.
!macro customUnInstall
  !insertmacro assertInstallDirSafe "uninstall"

  ; Uninstalling removes $INSTDIR wholesale, and the profile lives inside it. Move the
  ; folder beside the installation first so an uninstall is recoverable: the next install
  ; picks it up again, and the user can also copy it out by hand.
  !insertmacro parkInstallDataDir
!macroend

!macro customInit
  ; Nothing may be renamed or removed before the installation folder has been validated.
  !insertmacro assertInstallDirSafe "install"
  ; If a per-machine (all users) installation exists, ensure we have admin privileges.
  ; Without elevation, the installer cannot close the running app or manage the
  ; per-machine installation, causing "cannot close app" errors during both
  ; silent updates and manual reinstalls.
  ReadRegStr $R0 HKLM "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "QuietUninstallString"
  ${If} $R0 != ""
    UserInfo::GetAccountType
    Pop $R1
    ${If} $R1 != "admin"
      ${GetParameters} $R2
      ExecShell "runas" "$EXEPATH" "$R2"
      ${If} ${Errors}
        SetErrorLevel 1
      ${Else}
        SetErrorLevel 0
      ${EndIf}
      Quit
    ${EndIf}
  ${EndIf}

  Push $0
  Push $1
  Push $2
  Push $3
  Push $4

  ; Check architecture compatibility first
  Call checkArchitectureCompatibility
  ${If} $0 != "1"
    MessageBox MB_ICONEXCLAMATION "\
      Architecture Mismatch$\r$\n$\r$\n\
      This installer is not compatible with your system architecture.$\r$\n\
      Your system: $1$\r$\n\
      App architecture: $3$\r$\n$\r$\n\
      Please get the build that matches your system architecture from wherever you obtained this installer."
    Abort
  ${EndIf}

  Call checkVCRedist
  ${If} $0 != "1"
    ; VC++ is required - install automatically since declining would abort anyway
    ; Select download URL based on system architecture (stored in $1)
    ${If} $1 == "arm64"
      StrCpy $2 "https://aka.ms/vs/17/release/vc_redist.arm64.exe"
      StrCpy $3 "$TEMP\vc_redist.arm64.exe"
    ${Else}
      StrCpy $2 "https://aka.ms/vs/17/release/vc_redist.x64.exe"
      StrCpy $3 "$TEMP\vc_redist.x64.exe"
    ${EndIf}

    inetc::get /CAPTION " " /BANNER "Downloading Microsoft Visual C++ Redistributable..." \
      $2 $3 /END
    Pop $0  ; Get download status from inetc::get
    ${If} $0 != "OK"
      MessageBox MB_ICONSTOP|MB_YESNO "\
        Failed to download Microsoft Visual C++ Redistributable.$\r$\n$\r$\n\
        Error: $0$\r$\n$\r$\n\
        Would you like to open the download page in your browser?$\r$\n\
        $2" IDYES openDownloadUrl IDNO skipDownloadUrl
      openDownloadUrl:
        ExecShell "open" $2
      skipDownloadUrl:
      Abort
    ${EndIf}

    ExecWait "$3 /install /quiet /norestart"
    ; Note: vc_redist exit code is unreliable, verify via registry check instead

    Call checkVCRedist
    ${If} $0 != "1"
      MessageBox MB_ICONSTOP|MB_YESNO "\
        Microsoft Visual C++ Redistributable installation failed.$\r$\n$\r$\n\
        Would you like to open the download page in your browser?$\r$\n\
        $2$\r$\n$\r$\n\
        The installation of ${PRODUCT_NAME} cannot continue." IDYES openInstallUrl IDNO skipInstallUrl
      openInstallUrl:
        ExecShell "open" $2
      skipInstallUrl:
      Abort
    ${EndIf}
  ${EndIf}
    Pop $4
    Pop $3
    Pop $2
    Pop $1
    Pop $0

  ; An update replaces the whole application folder, so the profile it contains has to be
  ; out of the way before the previous version uninstaller runs.
  !insertmacro parkInstallDataDir
!macroend

; Windows caches an executable's icon per file path, so replacing Tianshu.exe with
; a build that ships a new icon keeps showing the old bitmap until the icon cache is
; rebuilt (sign out / rebuild iconcache). Pointing the shortcuts at the standalone
; icon.ico that ships next to the app gives the shell a different icon source, which
; it resolves immediately - no cache invalidation needed on the user's machine.
!macro customInstall
  ; The new files are in place, so the profile the previous version left aside goes back
  ; where the app expects to find it.
  !insertmacro restoreInstallDataDir

  ; Data lives beside the installation, on the same drive (<drive>:\TianshuData). Creating
  ; it here means the first launch already has a writable home. Failure is not fatal: a
  ; per-user install on a protected drive root keeps the default %APPDATA% location.
  StrCpy $R9 "$INSTDIR" 2
  ${If} $R9 != ""
    CreateDirectory "$R9\TianshuData"
    ClearErrors
  ${EndIf}

  ${If} ${FileExists} "$INSTDIR\resources\icon.ico"
    CreateShortCut "$DESKTOP\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\icon.ico" 0 SW_SHOWNORMAL "" "${PRODUCT_NAME}"
    CreateShortCut "$SMPROGRAMS\${PRODUCT_NAME}.lnk" "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "" "$INSTDIR\resources\icon.ico" 0 SW_SHOWNORMAL "" "${PRODUCT_NAME}"
  ${EndIf}
!macroend

!ifndef BUILD_UNINSTALLER
  ; Canonicalize path syntax (., .., repeated/trailing backslashes) without requiring the directory to exist.
  Function normalizeInstallPath
    Exch $R0
    Push $R1
    Push $R2
    ${If} $R0 != ""
      StrCpy $R1 ""
      System::Call 'kernel32::GetFullPathName(t R0, i ${NSIS_MAX_STRLEN}, t .R1, p 0) i.R2'
      ${If} $R2 > 0
      ${AndIf} $R2 < ${NSIS_MAX_STRLEN}
      ${AndIf} $R1 != ""
        StrCpy $R0 "$R1"
      ${EndIf}
      ${Do}
        StrLen $R1 "$R0"
        ${If} $R1 <= 3
          ${Break}
        ${EndIf}
        StrCpy $R2 "$R0" 1 -1
        ${If} $R2 != "\"
          ${Break}
        ${EndIf}
        StrCpy $R0 "$R0" -1
      ${Loop}
    ${EndIf}
    Pop $R2
    Pop $R1
    Exch $R0
  FunctionEnd

  !macro customInstall
    ; NSIS records $OUTDIR as the shortcut working directory.
    SetOutPath "$INSTDIR"

    Push $R0
    Push $R1
    ; Use the selected scope's pre-uninstall folder; HKCU cleanup can clobber $installationDir.
    ${If} $installMode == "all"
      StrCpy $R0 "$perMachineInstallationFolder"
    ${Else}
      StrCpy $R0 "$perUserInstallationFolder"
    ${EndIf}
    ${If} $R0 != ""
      Push $R0
      Call normalizeInstallPath
      Pop $R0
      Push "$INSTDIR"
      Call normalizeInstallPath
      Pop $R1
      ${If} $R0 != $R1
        StrCpy $R0 "true"
      ${Else}
        StrCpy $R0 "false"
      ${EndIf}
    ${Else}
      StrCpy $R0 "false"
    ${EndIf}
    Pop $R1

    !ifndef DO_NOT_CREATE_START_MENU_SHORTCUT
      ${IfNot} ${FileExists} "$newStartMenuLink"
      ${OrIf} $R0 == "true"
        !insertmacro createMenuDirectory
        ClearErrors
        CreateShortCut "$newStartMenuLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
        ; Fall back to $appExe on creation or relocation-refresh failure so doStartApp never targets a missing or stale link.
        ${IfNot} ${Errors}
        ${AndIf} ${FileExists} "$newStartMenuLink"
          WinShell::SetLnkAUMI "$newStartMenuLink" "${APP_ID}"
          StrCpy $launchLink "$newStartMenuLink"
        ${Else}
          ClearErrors
          StrCpy $launchLink "$appExe"
        ${EndIf}
      ${EndIf}
    !endif

    !ifndef DO_NOT_CREATE_DESKTOP_SHORTCUT
      ${IfNot} ${isNoDesktopShortcut}
        ${IfNot} ${FileExists} "$newDesktopLink"
        ${OrIf} $R0 == "true"
          CreateShortCut "$newDesktopLink" "$appExe" "" "$appExe" 0 "" "" "${APP_DESCRIPTION}"
          ClearErrors
          WinShell::SetLnkAUMI "$newDesktopLink" "${APP_ID}"
          System::Call 'Shell32::SHChangeNotify(i 0x8000000, i 0, i 0, i 0)'
        ${EndIf}
      ${EndIf}
    !endif

    Pop $R0
  !macroend
!endif
