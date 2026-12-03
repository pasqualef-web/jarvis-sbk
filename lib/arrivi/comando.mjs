// Il comando che la scheda «Il tuo SBK, il tuo Jarvis, i tuoi md» mostra da copiare: aggiunge la porta MCP
// dell'assistente al Claude Code della persona (quello con cui usa il suo SBK o il suo Jarvis), con i percorsi veri
// dell'app installata, e dice come si toglie. La porta la lancia il Claude dell'altra parte, con il Node dell'app,
// sullo stesso computer: nessuna porta di rete.

import path from 'node:path';
import { RADICE } from '../config.mjs';
import { slug } from './cassetta.mjs';

/** Fra apici per la shell: su Mac e Linux apici singoli (niente si espande), su Windows doppi. */
function fraApici(testo, piattaforma) {
  const t = String(testo);
  if (piattaforma === 'win32') return `"${t.replace(/"/g, '\\"')}"`;
  return `'${t.replace(/'/g, `'\\''`)}'`;
}

/**
 * Il nome del server nel Claude dell'altra parte: dall'app installata («Assistente AI» → `assistente-ai`, la variante
 * di prova `assistente-ai-prova`), altrimenti `jarvis-sbk`.
 */
export function nomeDellaPorta({ fileConfig, installato }) {
  if (installato && fileConfig) return slug(path.basename(path.dirname(path.resolve(fileConfig)))) || 'assistente-ai';
  return 'jarvis-sbk';
}

/**
 * I comandi per Claude Code: `aggiungi` (da incollare nel Terminale) e `togli`. Null se non si sa quale configurazione
 * dare alla porta.
 * @param {{ fileConfig?: string, installato?: boolean, node?: string, radice?: string, piattaforma?: string }} cosa
 */
export function comandoPorta({ fileConfig, installato = false, node = process.execPath, radice = RADICE, piattaforma = process.platform, segno = null } = {}) {
  if (!fileConfig) return null;
  const nome = nomeDellaPorta({ fileConfig, installato });
  const script = path.join(radice, 'mcp', 'porta.mjs');
  // il segno (nasce accendendo la porta): solo con lui «tieni sempre» vale per quello che arriva da questa porta
  const conSegno = typeof segno === 'string' && /^[0-9a-f]{24}$/.test(segno) ? ` --origine ${segno}` : '';
  return {
    nome,
    aggiungi: `claude mcp add --scope user ${nome} -- ${fraApici(node, piattaforma)} ${fraApici(script, piattaforma)} --config ${fraApici(path.resolve(fileConfig), piattaforma)}${conSegno}`,
    togli: `claude mcp remove --scope user ${nome}`,
    // in Claude Code i prompt della porta diventano comandi che cominciano così
    prompt: `/mcp__${nome}__`,
  };
}
