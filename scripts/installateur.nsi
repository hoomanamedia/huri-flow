; Installateur Windows, compilable aussi depuis Linux ou macOS : makensis scripts/installateur.nsi
Unicode true
SetCompressor /SOLID lzma
!include "MUI2.nsh"
!define CLE "Software\Microsoft\Windows\CurrentVersion\Uninstall\Huri Flow"
Name "Huri Flow"
OutFile "..\dist\Huri-Flow-1.0.0-Windows.exe"
InstallDir "$LOCALAPPDATA\Programs\Huri Flow"
RequestExecutionLevel user
BrandingText "© 2026 HOOMANA MEDIA - Fait avec passion en Polynésie"
!define MUI_ICON "..\build\icon.ico"
!define MUI_UNICON "..\build\icon.ico"
!define MUI_FINISHPAGE_RUN "$INSTDIR\Huri Flow.exe"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"
VIProductVersion "1.0.0.0"
VIAddVersionKey /LANG=1036 "ProductName" "Huri Flow"
VIAddVersionKey /LANG=1036 "FileDescription" "Installation de Huri Flow"
VIAddVersionKey /LANG=1036 "FileVersion" "1.0.0"
VIAddVersionKey /LANG=1036 "LegalCopyright" "© 2026 HOOMANA MEDIA - Fait avec passion en Polynésie"
VIAddVersionKey /LANG=1036 "CompanyName" "HOOMANA MEDIA"
Section
  SetOutPath "$INSTDIR"
  File /r "..\dist\win-unpacked\*.*"
  WriteUninstaller "$INSTDIR\Desinstaller.exe"
  CreateShortcut "$SMPROGRAMS\Huri Flow.lnk" "$INSTDIR\Huri Flow.exe"
  CreateShortcut "$DESKTOP\Huri Flow.lnk" "$INSTDIR\Huri Flow.exe"
  WriteRegStr HKCU "${CLE}" "DisplayName" "Huri Flow"
  WriteRegStr HKCU "${CLE}" "DisplayVersion" "1.0.0"
  WriteRegStr HKCU "${CLE}" "Publisher" "HOOMANA MEDIA"
  WriteRegStr HKCU "${CLE}" "DisplayIcon" "$INSTDIR\Huri Flow.exe"
  WriteRegStr HKCU "${CLE}" "UninstallString" '"$INSTDIR\Desinstaller.exe"'
  WriteRegDWORD HKCU "${CLE}" "NoModify" 1
  WriteRegDWORD HKCU "${CLE}" "NoRepair" 1
SectionEnd
Section "Uninstall"
  RMDir /r "$LOCALAPPDATA\Programs\Huri Flow"
  Delete "$SMPROGRAMS\Huri Flow.lnk"
  Delete "$DESKTOP\Huri Flow.lnk"
  DeleteRegKey HKCU "${CLE}"
SectionEnd
