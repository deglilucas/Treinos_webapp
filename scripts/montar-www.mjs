// Copia o app web (raiz do repositório) para www/, a pasta que o Capacitor empacota no APK.
// Fica de fora tudo o que não é do app: Android, scripts, node_modules, identidade local.
import { cpSync, rmSync, mkdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const destino = join(raiz, 'www');
const itens = ['index.html', 'manifest.json', 'css', 'js', 'fonts', 'icons', 'img', 'data'];

rmSync(destino, { recursive: true, force: true });
mkdirSync(destino, { recursive: true });
for (const item of itens) {
  if (!existsSync(join(raiz, item))) throw new Error(`Falta ${item} na raiz`);
  cpSync(join(raiz, item), join(destino, item), { recursive: true });
}
// O service worker não é usado dentro do APK: os arquivos já vêm no pacote.
console.log(`www/ pronto: ${itens.join(', ')}`);
