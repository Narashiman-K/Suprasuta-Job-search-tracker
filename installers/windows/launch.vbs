' Starts the helper with no console window. The helper opens the browser by itself.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.Run """" & dir & "\node\node.exe"" """ & dir & "\app\helper\src\server.js""", 0, False
