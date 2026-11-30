import fs from 'fs';
import path from 'path';
import { buildOpenApiDocument } from './openapi';

const DEFAULT_OUT_PATH = path.resolve(__dirname, '../../../../docs/api/openapi.json');

function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes('--check');
  const outIndex = args.indexOf('--out');
  const outPath =
    outIndex >= 0 && args[outIndex + 1] ? path.resolve(args[outIndex + 1]) : DEFAULT_OUT_PATH;

  const doc = buildOpenApiDocument();
  const serialized = `${JSON.stringify(doc, null, 2)}\n`;

  if (checkOnly) {
    if (!fs.existsSync(outPath)) {
      console.error(`[openapi]: falta el archivo generado en ${outPath}. Ejecuta npm run openapi:export.`);
      process.exit(1);
    }
    const existing = fs.readFileSync(outPath, 'utf8').replace(/\r\n/g, '\n');
    if (existing !== serialized) {
      console.error(
        `[openapi]: ${outPath} está desactualizado respecto al código. Ejecuta npm run openapi:export.`
      );
      process.exit(1);
    }
    const pathCount = Object.keys(doc.paths ?? {}).length;
    console.log(`[openapi]: especificación válida y sincronizada (${pathCount} rutas en ${outPath}).`);
    return;
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, serialized, 'utf8');
  console.log(`[openapi]: especificación exportada en ${outPath} (${Object.keys(doc.paths ?? {}).length} rutas).`);
}

main();
