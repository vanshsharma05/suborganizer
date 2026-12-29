/** Makes a file and opens the phone's share menu on it. */

import { File, Paths } from 'expo-file-system';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';

/** Letters, digits and dashes, which every system accepts in a file name. */
const safeName = (name: string): string => name.replace(/[^A-Za-z0-9]+/g, '-').toLowerCase();

async function share(file: File, mimeType: string, UTI: string): Promise<void> {
  if (!(await Sharing.isAvailableAsync())) throw new Error('This phone cannot share files.');
  await Sharing.shareAsync(file.uri, { mimeType, UTI });
}

export async function sharePdf(html: string, name: string): Promise<void> {
  const { uri } = await Print.printToFileAsync({ html });
  // The printer picks a random name; whoever receives this should see a real one.
  const named = new File(Paths.cache, `${safeName(name)}.pdf`);
  if (named.exists) named.delete();
  new File(uri).move(named);
  await share(named, 'application/pdf', 'com.adobe.pdf');
}

export async function shareCsv(text: string, name: string): Promise<void> {
  const file = new File(Paths.cache, `${safeName(name)}.csv`);
  file.create({ overwrite: true });
  file.write(text);
  await share(file, 'text/csv', 'public.comma-separated-values-text');
}
