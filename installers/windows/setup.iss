; Inno Setup script. Build: iscc setup.iss /DAppVersion=0.1.0 /DStage=..\..\dist
#ifndef AppVersion
#define AppVersion "0.1.0"
#endif
#ifndef Stage
#define Stage "..\..\dist"
#endif
[Setup]
AppId={{6B1B3E52-7F1A-4C0E-9C55-5A4B0C3D2E11}
AppName=Suprasuta Job Search & Tracker
AppVersion={#AppVersion}
AppPublisher=Suprasuta
DefaultDirName={localappdata}\Suprasuta Job Search
PrivilegesRequired=lowest
DisableProgramGroupPage=yes
OutputDir={#Stage}
OutputBaseFilename=Suprasuta-Job-Search-Setup
Compression=lzma2
SolidCompression=yes
[Files]
Source: "{#Stage}\app\*"; DestDir: "{app}\app"; Flags: recursesubdirs ignoreversion
Source: "{#Stage}\node\*"; DestDir: "{app}\node"; Flags: recursesubdirs ignoreversion
Source: "launch.vbs"; DestDir: "{app}"; Flags: ignoreversion
[Icons]
Name: "{autoprograms}\Suprasuta Job Search"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""
Name: "{autodesktop}\Suprasuta Job Search"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; Tasks: desktop
Name: "{userstartup}\Suprasuta Job Search helper"; Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; Tasks: autostart
[Tasks]
Name: "desktop"; Description: "Put an icon on the desktop"
Name: "autostart"; Description: "Start the helper when I sign in to Windows"; Flags: unchecked
[Run]
Filename: "{sys}\wscript.exe"; Parameters: """{app}\launch.vbs"""; Description: "Open Suprasuta Job Search now"; Flags: postinstall nowait skipifsilent
