; Um .exe so: na primeira vez extrai pra pasta do usuario e abre; depois so abre.
Unicode true
ManifestDPIAware true
SetCompressor /SOLID lzma
SetCompressorDictSize 64
!include LogicLib.nsh
!include FileFunc.nsh
Name "Livery Studio"
Caption "Livery Studio"
OutFile "${OUT}"
Icon "${ROOT}/assets/icon.ico"
RequestExecutionLevel user
AutoCloseWindow true
ShowInstDetails nevershow
BrandingText " "
SubCaption 3 " "
VIProductVersion "${VER}.0"
VIAddVersionKey "ProductName" "Livery Studio"
VIAddVersionKey "FileDescription" "Livery Studio"
VIAddVersionKey "FileVersion" "${VER}"
VIAddVersionKey "ProductVersion" "${VER}"
VIAddVersionKey "LegalCopyright" "Editor de arte baseado no PhotoCraft (MIT/Apache-2.0)"
LoadLanguageFile "${NSISDIR}/Contrib/Language files/PortugueseBR.nlf"
Page instfiles
Function .onInit
  StrCpy $INSTDIR "$LOCALAPPDATA\LiveryStudio\${ID}"
  ${If} ${FileExists} "$INSTDIR\pronto.txt"
  ${AndIf} ${FileExists} "$INSTDIR\Livery Studio.exe"
    SetOutPath "$INSTDIR"
    Exec '"$INSTDIR\Livery Studio.exe"'
    Quit
  ${EndIf}
FunctionEnd
Section
  DetailPrint "Preparando o Livery Studio. Isso só acontece na primeira vez."
  SetDetailsPrint none
  SetOutPath "$INSTDIR"
  ClearErrors
  File /r "${APP}/*"
  ${If} ${Errors}
    MessageBox MB_ICONSTOP "Não consegui preparar o Livery Studio. Confira se há 700 MB livres no disco e tente de novo."
    Abort
  ${EndIf}
  FileOpen $0 "$INSTDIR\pronto.txt" w
  FileWrite $0 "${VER}"
  FileClose $0
  Exec '"$INSTDIR\Livery Studio.exe"'
SectionEnd
