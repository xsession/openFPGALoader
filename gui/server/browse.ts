import { existsSync } from 'node:fs';
import path from 'node:path';

export interface BrowseRequest {
  /** Ask for a file to write (a new name allowed), not one that exists: Read flash's output file. */
  save?: boolean;
  /** The name or path in the field now: where the dialog starts. */
  name?: string;
}

/** Whether a program is on PATH. */
export function onPath(executable: string, searchPath = process.env.PATH ?? ''): boolean {
  const endings = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  return searchPath.split(path.delimiter).filter(Boolean).some(folder => endings.some(ending => existsSync(path.join(folder, executable + ending))));
}

const powershellText = (text: string) => `'${text.replace(/'/g, "''")}'`;
const appleText = (text: string) => `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/**
 * The native dialog that asks for a file, per platform: an Open dialog, or a Save dialog for `save`. On Linux zenity
 * (GNOME and most desktops) and else kdialog (KDE). Null when the platform has none.
 */
export function browseCommand({ save = false, name = '' }: BrowseRequest = {}, platform: NodeJS.Platform = process.platform,
  have: (executable: string) => boolean = onPath): { executable: string; args: string[] } | null {
  const title = save ? 'Save as' : 'Select file';
  if (platform === 'win32') {
    const script = [
      '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
      'Add-Type -AssemblyName System.Windows.Forms',
      `$dialog = New-Object System.Windows.Forms.${save ? 'SaveFileDialog' : 'OpenFileDialog'}`,
      `$dialog.Title = ${powershellText(title)}`,
      "$dialog.Filter = 'All files (*.*)|*.*'",
      ...(save ? ['$dialog.OverwritePrompt = $true', ...(name ? [`$dialog.FileName = ${powershellText(name)}`] : [])]
        : ['$dialog.CheckFileExists = $true', '$dialog.Multiselect = $false']),
      'if ($dialog.ShowDialog() -eq [System.Windows.Forms.DialogResult]::OK) { Write-Output $dialog.FileName }'
    ].join('; ');
    return { executable: 'powershell.exe', args: ['-NoProfile', '-STA', '-ExecutionPolicy', 'Bypass', '-Command', script] };
  }
  if (platform === 'darwin') {
    const ask = save ? `choose file name with prompt ${appleText(title)}${name ? ` default name ${appleText(path.basename(name))}` : ''}`
      : `choose file with prompt ${appleText(title)}`;
    return { executable: 'osascript', args: ['-e', `POSIX path of (${ask})`] };
  }
  if (platform === 'linux' || platform === 'freebsd' || platform === 'openbsd') {
    if (have('zenity')) {
      return { executable: 'zenity', args: ['--file-selection', `--title=${title}`, ...(save ? ['--save', '--confirm-overwrite'] : []), ...(name ? [`--filename=${name}`] : [])] };
    }
    if (have('kdialog')) return { executable: 'kdialog', args: [save ? '--getsavefilename' : '--getopenfilename', name || '.', '--title', title] };
  }
  return null;
}
