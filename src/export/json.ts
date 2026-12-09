import { mkdir, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { CrawlExportBundle } from '../shared/types.ts';
import { sortMessagesAscending } from '../crawl/normalizer.ts';

async function writeTextAtomic(destination: string, contents: string): Promise<void> {
  const temporaryPath = `${destination}.${process.pid}.${randomUUID()}.tmp`;
  await writeFile(temporaryPath, contents, 'utf8');
  await rename(temporaryPath, destination);
}

export async function writeJsonExport(
  bundle: CrawlExportBundle,
  outputDir: string,
): Promise<string> {
  await mkdir(outputDir, { recursive: true });
  const destination = path.join(outputDir, 'messages.json');
  const orderedBundle: CrawlExportBundle = {
    ...bundle,
    messages: sortMessagesAscending([...bundle.messages]),
    threads: bundle.threads.map((thread) => ({
      ...thread,
      messages: sortMessagesAscending([...thread.messages]),
    })),
  };
  await writeTextAtomic(destination, `${JSON.stringify(orderedBundle, null, 2)}\n`);
  return destination;
}
