// L'avviatore dell'installabile compilato al volo per le prove, come lo compila windows/costruisci.ps1 (con le librerie
// di WebView2 prese dalla cache che riempie lo script). Serve il compilatore C# di Windows.

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { RADICE } from '../../lib/config.mjs';

export const CSC = path.join(process.env.WINDIR ?? 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe');
const VERSIONE_WV2 = fs.readFileSync(path.join(RADICE, 'windows', 'costruisci.ps1'), 'utf8').match(/^\$WebView2 = '([\d.]+)'$/m)?.[1];
export const PACCHETTO_WV2 = path.join(RADICE, 'windows', 'cache', `microsoft.web.webview2.${VERSIONE_WV2}.nupkg`);

/** Vero se qui si può compilare l'avviatore: Windows, il compilatore C# e il pacchetto di WebView2 nella cache. */
export const siCompila = process.platform === 'win32' && fs.existsSync(CSC) && fs.existsSync(PACCHETTO_WV2);

/** Compila l'avviatore in `cartella` e restituisce il percorso dell'exe. */
export function compilaAvviatore(cartella) {
  const zip = path.join(cartella, 'wv2.zip');
  fs.copyFileSync(PACCHETTO_WV2, zip);
  execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `Expand-Archive -LiteralPath '${zip}' -DestinationPath '${path.join(cartella, 'wv2')}'`], { stdio: 'pipe', windowsHide: true, timeout: 120000 });
  const lib = path.join(cartella, 'wv2', 'lib', 'net462');
  for (const f of ['Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.WinForms.dll']) fs.copyFileSync(path.join(lib, f), path.join(cartella, f));
  const exe = path.join(cartella, 'AssistenteAI.exe');
  execFileSync(CSC, ['/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/reference:System.Security.dll', '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll',
    `/reference:${path.join(cartella, 'Microsoft.Web.WebView2.Core.dll')}`, `/reference:${path.join(cartella, 'Microsoft.Web.WebView2.WinForms.dll')}`,
    `/out:${exe}`, path.join(RADICE, 'windows', 'Avviatore.cs'), path.join(RADICE, 'windows', 'Finestra.cs')], { stdio: 'pipe', windowsHide: true, timeout: 60000 });
  return exe;
}
