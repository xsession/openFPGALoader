; openFPGALoader Windows Installer - Inno Setup Script
; SPDX-License-Identifier: Apache-2.0

#define MyAppName "openFPGALoader"
#ifndef MyAppVersion
#define MyAppVersion "0.0.0"
#endif
#define MyAppPublisher "openFPGALoader"
#define MyAppURL "https://github.com/xsession/openFPGALoader"
#define MyAppExeName "openFPGALoader.exe"
#ifndef MyOutputDir
#define MyOutputDir "Z:\dist"
#endif

[Setup]
AppId={{A8F5B2D1-3C94-4E7A-B6D2-1F8E3A5C7D90}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
DefaultDirName={autopf}\openFPGALoader
DefaultGroupName={#MyAppName}
AllowNoIcons=yes
OutputDir={#MyOutputDir}
OutputBaseFilename=openFPGALoader-{#MyAppVersion}-win64-setup
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=admin
ChangesEnvironment=yes
DisableProgramGroupPage=yes
LicenseFile=Z:\license

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked
Name: "addpath"; Description: "Add openFPGALoader to system PATH"; GroupDescription: "Installation options:"
Name: "installdrivers"; Description: "Install Xilinx Platform Cable USB drivers"; GroupDescription: "Driver installation:"; Flags: unchecked
Name: "xpcuaccelerated"; Description: "Enable accelerated XPCU JTAG transfers (sets OPENFPGALOADER_XPCU_ACCELERATED=1)"; GroupDescription: "Xilinx Platform Cable USB:"; Flags: unchecked

[Files]
Source: "Z:\dist\install\bin\openFPGALoader.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "Z:\dist\install\share\openFPGALoader\*"; DestDir: "{app}\share\openFPGALoader"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "Z:\dist\installer\xilinx-platform-cable-windows\*"; DestDir: "{app}\drivers\xilinx"; Flags: ignoreversion recursesubdirs createallsubdirs; Tasks: installdrivers
; Zadig (libwdi GUI driver installer) is a general-purpose tool for installing
; WinUSB drivers on any FTDI/JTAG cable, so install it unconditionally.
Source: "Z:\dist\installer\xilinx-platform-cable-windows\bin\x64\zadig.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{group}\Zadig Driver Installer"; Filename: "{app}\zadig.exe"
Name: "{group}\{cm:UninstallProgram,{#MyAppName}}"; Filename: "{uninstallexe}"
Name: "{commondesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Registry]
; Persist the XPCU accelerated-mode override for the installing user when the
; optional task is selected. ChangesEnvironment=yes broadcasts the update.
Root: HKCU; Subkey: "Environment"; ValueType: string; ValueName: "OPENFPGALOADER_XPCU_ACCELERATED"; ValueData: "1"; Tasks: xpcuaccelerated; Flags: uninsdeletevalue

[Run]
; libwdi generates the signed-driver-compatible INF/CAT payload for each live
; XPCU identity, then installs it through the elevated PowerShell helper.
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -ExecutionPolicy Bypass -File ""{app}\drivers\xilinx\install.ps1"" -Silent"; StatusMsg: "Installing Xilinx Platform Cable USB drivers..."; Tasks: installdrivers; Flags: runhidden waituntilterminated

[Code]
function AddToPath(Path: string): Boolean;
var
  oldPath: string;
begin
  if RegQueryStringValue(HKEY_LOCAL_MACHINE,
    'SYSTEM\CurrentControlSet\Control\Session Manager\Environment',
    'Path', oldPath) then
  begin
    if not Pos(';' + ExpandConstant('{app}') + ';', ';' + oldPath + ';') > 0 then
    begin
      oldPath := oldPath + ';' + ExpandConstant('{app}');
      RegWriteStringValue(HKEY_LOCAL_MACHINE,
        'SYSTEM\CurrentControlSet\Control\Session Manager\Environment',
        'Path', oldPath);
    end;
    Result := True;
  end
  else
    Result := False;
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if IsTaskSelected('addpath') then
    begin
      AddToPath(ExpandConstant('{app}'));
      // The WM_SETTINGCHANGE broadcast that makes Explorer and new terminals
      // pick up the updated PATH is handled natively by Inno at the end of
      // the install, because [Setup] sets ChangesEnvironment=yes.
    end;
  end;
end;
