const vscode = require('vscode');

function pathsForTab(tab) {
  const input = tab?.input;
  if (!input) return [];
  return input.original && input.modified
    ? [input.original, input.modified] : [input.uri];
}

async function copy(resources) {
  const paths = new Set();
  let skipped = 0;
  for (const uri of resources) {
    if (uri?.scheme !== 'file' || /["\r\n]/.test(uri.fsPath)) {
      skipped++;
      continue;
    }
    try {
      const stat = await vscode.workspace.fs.stat(uri);
      if (stat.type & vscode.FileType.File) paths.add(uri.fsPath);
      else skipped++;
    } catch { skipped++; }
  }
  if (!paths.size) {
    vscode.window.showWarningMessage('No local files found. Clipboard unchanged.');
    return;
  }
  await vscode.env.clipboard.writeText([...paths].map(p => '"' + p + '"').join(' '));
  vscode.window.setStatusBarMessage('Copied ' + paths.size + ' upload path' +
    (paths.size === 1 ? '' : 's') + (skipped ? ' • skipped ' + skipped : ''), 3500);
}

const path = require('path');

function parsePaths(text) {
  const lines = text.split(/\r?\n/).filter(Boolean);
  if (!lines.length || !lines.every(p => path.isAbsolute(p) && !p.includes('"'))) return [];
  return lines.map(p => vscode.Uri.file(p));
}

function expand(uris) {
  const tabs = vscode.window.tabGroups.activeTabGroup.tabs;
  return uris.flatMap(uri => {
    const matches = tabs.filter(t => (t.input?.modified || t.input?.uri)?.toString() === uri.toString());
    return matches.length === 1 ? pathsForTab(matches[0]) : [uri];
  });
}

async function fromMenu(...args) {
  const selected = args.find(a => Array.isArray(a) && a.length && a.every(u => u?.scheme));
  if (selected) return copy(expand(selected));

  // Forward the clicked resource and any editor context to the native command.
  const clicked = args.find(a => a?.scheme);
  if (!clicked || clicked.scheme !== 'file') {
    return vscode.window.showWarningMessage('No local tab supplied. Use Alt+U on the active diff.');
  }
  await vscode.commands.executeCommand('copyFilePath', ...args);
  const files = parsePaths(await vscode.env.clipboard.readText());
  const key = p => process.platform === 'win32' ? p.toLowerCase() : p;
  if (!files.some(u => key(u.fsPath) === key(clicked.fsPath))) {
    return vscode.window.showWarningMessage('Could not confirm the selection. Use Copy Path, then Format Copied Paths for Upload.');
  }
  return copy(expand(files));
}

exports.activate = context => {
  const groups = vscode.window.tabGroups;
  context.subscriptions.push(
    vscode.commands.registerCommand('uploadPaths.tabs', fromMenu),
    vscode.commands.registerCommand('uploadPaths.format', async () =>
      copy(parsePaths(await vscode.env.clipboard.readText()))),
    vscode.commands.registerCommand('uploadPaths.copy', (uri, selection) => {
      if (Array.isArray(selection) && selection.length) return copy(selection);
      if (uri?.scheme) return copy([uri]);
      return copy(pathsForTab(groups.activeTabGroup.activeTab));
    }),
    vscode.commands.registerCommand('uploadPaths.all', () =>
      copy(groups.all.flatMap(group => group.tabs.flatMap(pathsForTab))))
  );
};
