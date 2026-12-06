// Dosyayı işletim sisteminin varsayılan uygulamasıyla açar (rapor.html → varsayılan tarayıcı).
// `open` paketi Windows ve Mac farkını kendisi çözer; kabuğa özgü kod burada yazılmaz.
import open from 'open';

export async function openFile(file: string): Promise<void> {
  await open(file);
}
